"""Private background entrypoint. Arguments are from the host, never Python from a model."""
import bpy
import json
import array
import hashlib
from pathlib import Path

root = Path.cwd()
job = json.loads((root / "job.json").read_text(encoding="utf8"))
bpy.ops.wm.open_mainfile(filepath=str(root / "source.blend"), load_ui=False, use_scripts=False)
scene = bpy.context.scene
if bpy.data.libraries or any(i.source in {"FILE", "MOVIE", "SEQUENCE", "TILED"} and not i.packed_file and i.filepath for i in bpy.data.images):
    raise ValueError("pack_external_dependencies_first")
if job.get("camera"):
    cam = scene.objects.get(job["camera"])
    if not cam or cam.type != 'CAMERA':
        raise ValueError("camera_missing")
    scene.camera = cam
if not scene.camera:
    raise ValueError("camera_missing")


def values(v):
    return [round(n, 6) for n in v]


def emission(obj):
    sockets = []
    for slot in obj.material_slots:
        mat = slot.material
        if mat and mat.use_nodes:
            for node in mat.node_tree.nodes:
                name = {"BSDF_PRINCIPLED": "Emission Strength", "EMISSION": "Strength"}.get(node.type)
                if name and name in node.inputs:
                    socket = node.inputs[name]
                    if not socket.is_linked and socket.default_value > 0:
                        sockets.append((mat, socket))
    return sockets[0] if len(sockets) == 1 else (None, None)


def pair(obj):
    linked = obj.get("paired_light")
    points = sorted(((o.matrix_world.translation-obj.matrix_world.translation).length, o.name)
                    for o in scene.objects if o.type == "LIGHT" and o.data.type in {"POINT", "AREA", "SPOT"})
    if linked:
        return linked if any(n == linked for d,n in points) else None
    if points and points[0][0] <= max(obj.dimensions.length, .001) and (len(points)==1 or points[1][0]>points[0][0]*1.5):
        return points[0][1]
    return None


def describe(o, graph):
    record = dict(name=o.name, type=o.type, selected=o.select_get(),
                  location=values(o.matrix_world.translation), transform=[values(r) for r in o.matrix_world],
                  energy=None, writable=not o.library and not o.override_library)
    record.update(collections=sorted(c.name for c in o.users_collection), parent=o.parent.name if o.parent else None,
                  dimensions=values(o.dimensions), bounds=[values(p) for p in o.bound_box],
                  modifiers=[m.type for m in o.modifiers], data=o.data.name if o.data else None,
                  instances=o.data.users if o.data else 0,
                  materials=[dict(name=s.material.name,users=s.material.users,linked=bool(s.material.library))
                             for s in o.material_slots if s.material])
    if o.type == "LIGHT":
        record.update(energy=o.data.energy, lightType=o.data.type, color=values(o.data.color),
                      writable=record["writable"] and o.data.users==1 and not o.data.library and not o.data.animation_data)
    if o.type == "MESH":
        mat, socket = emission(o)
        if socket:
            record.update(emission=socket.default_value, pairedLight=pair(o),
                          writable=record["writable"] and o.data.users==1 and mat.users==1 and not mat.library and not mat.node_tree.animation_data)
        mesh = o.evaluated_get(graph).data
        h = hashlib.sha256()
        for data, prop, size, code in ((mesh.vertices, "co", 3, 'f'), (mesh.loops,"vertex_index",1,'i'), (mesh.polygons,"loop_total",1,'i')):
            buf = array.array(code,[0]) * (len(data)*size)
            data.foreach_get(prop, buf)
            h.update(buf.tobytes())
        record.update(geometry=h.hexdigest())
    return record


def snapshot():
    bpy.context.view_layer.update()
    cam = scene.camera
    graph = bpy.context.evaluated_depsgraph_get()
    return dict(version=bpy.app.version_string, name=scene.name,units=scene.unit_settings.system,
                metersPerUnit=scene.unit_settings.scale_length,
                dependencies=[dict(name=i.name,packed=bool(i.packed_file)) for i in bpy.data.images if i.filepath],
                frame=scene.frame_current,
                camera=cam.name, matrix=[values(row) for row in cam.matrix_world],
                lens=cam.data.lens, exposure=scene.view_settings.exposure,
                view=scene.view_settings.view_transform,
                resolution=[scene.render.resolution_x, scene.render.resolution_y],
                objects=[describe(o, graph) for o in sorted(scene.objects,key=lambda o:o.name)])


def light_patch(changes):
    objects = snapshot()["objects"]
    for change in changes:
        factor = change["factor"]
        light = scene.objects.get(change["light"])
        target = [r for r in objects if r["name"] == change["light"] and r["energy"] and r["writable"]]
        shades = [r for r in objects if r.get("pairedLight") == change["light"]]
        if not target or len(shades)!=1 or not shades[0]["writable"] or not .1 <= factor <= 4:
            raise ValueError("unsafe_target")
        light.data.energy *= factor
        emission(scene.objects[shades[0]["name"]])[1].default_value *= factor


def file_hash(file):
    with (root / file).open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()

def render(name):
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = job["samples"]
    scene.cycles.use_denoising = False
    scene.cycles.seed = 0
    scene.render.use_compositing = False
    scene.render.use_sequencer = False
    scene.render.use_border = False
    scene.render.use_multiview = False
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGB'
    scene.render.image_settings.color_depth = '8'
    scene.render.filepath = str(root / name)
    bpy.ops.render.render(write_still=True)


if job.get("edits"):
    light_patch(job["edits"])
    dest = str(root / "candidate.blend")
    bpy.ops.wm.save_as_mainfile(filepath=dest, check_existing=False)
    bpy.ops.wm.open_mainfile(filepath=dest, load_ui=False, use_scripts=False)
    scene = bpy.context.scene

scale = min(1, job["width"]/max(scene.render.resolution_x,scene.render.resolution_y))
scene.render.resolution_x = max(4, round(scene.render.resolution_x*scale))
scene.render.resolution_y = max(4, round(scene.render.resolution_y*scale))
scene.render.resolution_percentage = 100
report = snapshot()
render("preview.png")
(root / "report.json").write_text(json.dumps(report, allow_nan=False), encoding="utf8")

if job.get("edits"):
    receipt = {f:file_hash(f) for f in ["source.blend","candidate.blend","job.json","report.json","preview.png"]}
    (root / "receipt.tmp").write_text(json.dumps(receipt), encoding="utf8")
    (root / "receipt.tmp").replace(root / "receipt.json")
