// Diagnostic-only process totals. No strings, filenames, keys or addresses.
#ifndef WINDOWS_NODE_PERF_DIAG_JSON_H_
#define WINDOWS_NODE_PERF_DIAG_JSON_H_
#include <atomic>
#include <cstdio>
#include <cstdlib>
#include <cstddef>
#include <cstdint>
#include <type_traits>
namespace win_node_json_diag {
enum Stage { parse, scan_plain, scan_escaped, copy_plain, decode_bulk,
             decode_fused, fast_attempt, slow_entry, fast_scalar, fast_simd,
             slow_string, stages };
struct Cell {
  std::atomic<uint64_t> calls{0}, units{0}, marks{0}, close_pairs{0};
};
// stage, source width, destination width, length band, density band
inline Cell cells[stages][3][3][5][5];
inline void dump() {
  std::fputs("NODE_PERF_JSON_V1=[", stderr);
  bool first = true;
  for (int s=0; s<stages; ++s) for (int w=0; w<3; ++w)
    for (int d=0; d<3; ++d) for (int l=0; l<5; ++l) for (int e=0; e<5; ++e) {
      auto& c=cells[s][w][d][l][e];
      auto n=c.calls.load();
      if (!n) continue;
      std::fprintf(stderr,"%s[%d,%d,%d,%d,%d,%llu,%llu,%llu,%llu]",
        first?"":",",s,w,d,l,e,static_cast<unsigned long long>(n),
        static_cast<unsigned long long>(c.units.load()),
        static_cast<unsigned long long>(c.marks.load()),
        static_cast<unsigned long long>(c.close_pairs.load()));
      first=false;
    }
  std::fputs("]\n",stderr);
}
inline bool enabled() {
  static const bool result=[] {
    const char* p=std::getenv("NODE_PERF_JSON_COUNTS");
    if (!p || p[0]!='1' || p[1]!='\0') return false;
    return std::atexit(dump)==0;
  }();
  return result;
}
inline void add(Stage s, int w, int d, size_t len, size_t marks=0, size_t close=0) {
  if (!enabled()) return;
  const int l=len<8?0:len<32?1:len<128?2:len<1024?3:4;
  const uint64_t x=marks;
  const int e=!marks?0:x*8<len?1:x*4<len?2:x*2<len?3:4;
  auto& c=cells[s][w][d][l][e];
  c.calls.fetch_add(1,std::memory_order_relaxed);
  c.units.fetch_add(len,std::memory_order_relaxed);
  c.marks.fetch_add(marks,std::memory_order_relaxed);
  c.close_pairs.fetch_add(close,std::memory_order_relaxed);
}
template<class C>
inline void emitted(Stage s, const C* chars, size_t len) {
  if (!enabled()) return;
  size_t marks=0, close=0, last=0;
  for (size_t i=0;i<len;++i) {
    const unsigned c=static_cast<typename std::make_unsigned<C>::type>(chars[i]);
    bool escape=c<32 || c==34 || c==92;
    if constexpr(sizeof(C)==2) {
      if (c>=0xd800 && c<=0xdfff) {
        if (c<0xdc00 && i+1<len &&
            static_cast<unsigned>(chars[i+1])>=0xdc00 &&
            static_cast<unsigned>(chars[i+1])<=0xdfff) {++i;continue;}
        escape=true;
      }
    }
    if (escape) { if (marks && i-last<=8) ++close; ++marks; last=i; }
  }
  add(s,sizeof(C),0,len,marks,close);
}
}  // namespace win_node_json_diag
#endif
