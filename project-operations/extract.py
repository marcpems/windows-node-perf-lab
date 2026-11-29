import os,sys,stat,pathlib,zipfile
src,dest=sys.argv[1:]
base=pathlib.Path(dest).resolve(); count=total=0
with zipfile.ZipFile(src) as archive:
    for z in archive.infolist():
        parts=pathlib.PurePosixPath(z.filename).parts[1:]
        if not parts or z.is_dir():continue
        if stat.S_ISLNK(z.external_attr>>16):continue
        if any(s in ('.','..') or ':' in s or '\\' in s for s in parts):raise ValueError('unsafe archive path')
        path=(base/pathlib.Path(*parts)).resolve()
        if not path.is_relative_to(base):raise ValueError('unsafe archive path')
        count+=1;total+=z.file_size
        if count>30000 or total>650*1024*1024 or z.file_size>50*1024*1024:raise ValueError('source budget exceeded')
        path.parent.mkdir(parents=True,exist_ok=True)
        path.write_bytes(archive.read(z))
