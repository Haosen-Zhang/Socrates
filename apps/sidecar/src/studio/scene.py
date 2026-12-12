"""Private background entrypoint. Arguments are from the host, never Python from a model."""
import bpy
import json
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


def snapshot():
    bpy.context.view_layer.update()
    cam = scene.camera
    return dict(version=bpy.app.version_string, name=scene.name, frame=scene.frame_current,
                camera=cam.name, matrix=[values(row) for row in cam.matrix_world],
                lens=cam.data.lens, exposure=scene.view_settings.exposure,
                view=scene.view_settings.view_transform,
                resolution=[scene.render.resolution_x, scene.render.resolution_y],
                objects=[dict(name=o.name, type=o.type, selected=o.select_get(),
                              location=values(o.matrix_world.translation),
                              energy=o.data.energy if o.type == 'LIGHT' else None)
                         for o in scene.objects])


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


scale = min(1, job["width"]/max(scene.render.resolution_x,scene.render.resolution_y))
scene.render.resolution_x = max(4, round(scene.render.resolution_x*scale))
scene.render.resolution_y = max(4, round(scene.render.resolution_y*scale))
scene.render.resolution_percentage = 100
report = snapshot()
render("preview.png")
(root / "report.json").write_text(json.dumps(report, allow_nan=False), encoding="utf8")
