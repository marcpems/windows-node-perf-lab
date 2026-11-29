"""Install benchmark-only native aggregate counters into the pinned public selector."""
import pathlib, shutil, subprocess, sys
root = pathlib.Path(sys.argv[1]).resolve()
sha = subprocess.check_output(["git","-C",str(root),"rev-parse","HEAD"],text=True).strip()
assert sha == "583e51691359fb9ff8c4cb854eabf927a83399ee", sha
src = root / "deps/v8/src/json"
patches = {
"json-parser.cc": [
("MaybeHandle<Object> JsonParser<Char>::ParseJson(bool should_track_json_source) {",
 "  win_node_json_diag::add(win_node_json_diag::parse,sizeof(Char),0,end_-cursor_);"),
("      return JsonString(start, length, convert, internalize, has_escape, dense);", None),
("    SinkChar* dest = intermediate->GetChars(no_gc);",
 """    const bool fused = sizeof(Char)==2 && sizeof(SinkChar)==2 && string.dense_escapes();
    win_node_json_diag::add(!string.has_escape()?win_node_json_diag::copy_plain:
      fused?win_node_json_diag::decode_fused:win_node_json_diag::decode_bulk,
      sizeof(Char),sizeof(SinkChar),string.length());""")],
"json-stringifier.cc":[
("    return FastJsonStringify(isolate, object);", None),
("    return stringifier.Stringify(object, replacer, gap);", None),
("  constexpr int kUseSimdLengthThreshold = 32 / sizeof(SrcChar);",
 "  win_node_json_diag::emitted(length>=kUseSimdLengthThreshold?win_node_json_diag::fast_simd:win_node_json_diag::fast_scalar,chars,length);"),
("  if V8_LIKELY (EscapedLengthIfCurrentPartFits(vector.size())) {", None)]}
before = {
"return JsonString":"win_node_json_diag::add(has_escape?win_node_json_diag::scan_escaped:win_node_json_diag::scan_plain,sizeof(Char),convert?3-sizeof(Char):sizeof(Char),length,offset-start);",
"return FastJsonStringify":"win_node_json_diag::add(win_node_json_diag::fast_attempt,0,0,0);",
"return stringifier.Stringify":"win_node_json_diag::add(win_node_json_diag::slow_entry,0,0,0);",
"if V8_LIKELY":"if (!raw_json) win_node_json_diag::emitted(win_node_json_diag::slow_string,vector.begin(),vector.size());"}
for file, inserts in patches.items():
    p=src/file; text=p.read_text(encoding="utf-8")
    k="namespace v8 {"
    assert text.count(k)==1
    text=text.replace(k,'#include "src/json/win-node-json-diag.h"\n\n'+k)
    for anchor, after in inserts:
        assert text.count(anchor)==1,(file,anchor)
        if after is not None: replacement=anchor+"\n"+after
        else:
            msg,=[v for prefix,v in before.items() if anchor.lstrip().startswith(prefix)]
            replacement=anchor[:len(anchor)-len(anchor.lstrip())]+msg+"\n"+anchor
        text=text.replace(anchor,replacement)
    p.write_text(text,encoding="utf-8")
shutil.copyfile(pathlib.Path(__file__).with_name("counts.h"),src/"win-node-json-diag.h")
