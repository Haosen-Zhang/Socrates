"""Optional Blender add-on. Sends local status only. No listener or command interface."""
bl_info = {"name":"Socrates saved scene status","author":"Socrates","version":(1,0,0),
           "blender":(4,3,0),"category":"System"}
import bpy
import os
import json
import time
import hashlib
import tempfile
from pathlib import Path


def heartbeat():
    if not bpy.data.filepath:
        return 2
    scene = bpy.context.scene
    source = os.path.realpath(bpy.data.filepath).replace("\\","/")
    key = hashlib.sha256(source.encode()).hexdigest()
    folder = Path(tempfile.gettempdir()) / ("socrates-status-"+key)
    try:
        folder.mkdir(mode=0o700,exist_ok=True)
        if folder.is_symlink() or (hasattr(os,"getuid") and folder.stat().st_uid != os.getuid()):
            return 2
        state = dict(version=bpy.app.version_string, scene=scene.name, instance=os.getpid(), updated=time.time(),
                     dirty=bpy.data.is_dirty, selected=[o.name for o in scene.objects if o.select_get()][:500])
        with tempfile.NamedTemporaryFile(dir=folder,mode="w",delete=False,encoding="utf8") as output:
            json.dump(state,output)
        os.replace(output.name, folder/(str(os.getpid())+".json"))
    except (OSError,RuntimeError):
        pass
    return 2


def register():
    if not bpy.app.timers.is_registered(heartbeat):
        bpy.app.timers.register(heartbeat,persistent=True)


def unregister():
    if bpy.app.timers.is_registered(heartbeat):
        bpy.app.timers.unregister(heartbeat)


if __name__ == "__main__":
    register()
