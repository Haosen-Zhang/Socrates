"""Unreal Editor 5.5 PythonScriptPlugin entry point. Only runs in the host's disposable project."""
import hashlib
import json
import os
from pathlib import Path
import time
import unreal

ROOT = Path(unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_dir())).resolve()
if ROOT != Path(__file__).resolve().parent or not (ROOT / "SocratesCheck.uproject").is_file():
    raise RuntimeError("wrong_project")
config = json.loads((ROOT / "request.json").read_text(encoding="utf8"))
if (ROOT / ".socrates-stage").read_text(encoding="utf8") != config["key"] or ROOT.name != config["key"]:
    raise RuntimeError("wrong_stage")
engine = unreal.SystemLibrary.get_engine_version()
report = None
log = []
handle = None


def publish(phase, code=""):
    if not log or log[-1] != phase:
        log.append(phase)
    payload = dict(key=config["key"], phase=phase, error=code, report=report, log=log)
    temp = ROOT / "progress.tmp"
    temp.write_text(json.dumps(payload, allow_nan=False), encoding="utf8")
    os.replace(temp, ROOT / "progress.json")
    unreal.log("Socrates " + phase + " " + code)


def xyz(v):
    return [v.x, v.y, v.z]


def finish():
    if handle is not None:
        unreal.unregister_slate_post_tick_callback(handle)
    unreal.EditorPythonScripting.set_keep_python_script_alive(False)
    unreal.SystemLibrary.quit_editor()


def tick(_):
    try:
        if time.monotonic()-started > 120:
            publish("partial","screenshot_timeout")
            finish()
            return
        if not capture.is_task_done():
            return
        name = ROOT / "view.png"
        if not name.is_file():
            return
        data = name.read_bytes()
        if not data.startswith(b"\x89PNG\r\n\x1a\n") or not data.endswith(b"IEND\xaeB\x60\x82"):
            return
        report["screenshot"] = True
        publish("done")
        finish()
    except Exception as error:
        unreal.log_error(str(error))
        publish("partial","capture_failed")
        finish()


def import_mesh(world):
    source = ROOT / "lantern.fbx"
    if hashlib.sha256(source.read_bytes()).hexdigest() != config["digest"]:
        raise RuntimeError("source_changed")
    destination = "/Game/SocratesValidation"
    assets = unreal.get_editor_subsystem(unreal.EditorAssetSubsystem)
    if assets.does_directory_exist(destination):
        raise RuntimeError("destination_exists")
    unreal.SystemLibrary.execute_console_command(world,"Interchange.FeatureFlags.Import.FBX 0")
    task = unreal.AssetImportTask()
    settings = unreal.FbxImportUI()
    settings.set_editor_property("automated_import_should_detect_type", False)
    settings.set_editor_property("mesh_type_to_import", unreal.FBXImportType.FBXIT_STATIC_MESH)
    settings.set_editor_property("import_as_skeletal",False)
    settings.set_editor_property("import_materials",True)
    settings.set_editor_property("import_textures",False)
    settings.set_editor_property("import_mesh",True)
    data = settings.get_editor_property("static_mesh_import_data")
    for field,value in dict(combine_meshes=False,auto_generate_collision=False,convert_scene=True,
                            convert_scene_unit=True,import_uniform_scale=1.0).items():
        data.set_editor_property(field,value)
    for field,value in dict(automated=True,replace_existing=False,save=True,options=settings,
                            destination_path=destination,filename=str(source)).items():
        task.set_editor_property(field,value)
    unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks([task])
    paths = task.get_editor_property("imported_object_paths")
    objects = [assets.load_asset(p) for p in paths if str(p).startswith(destination+"/")]
    meshes = [m for m in objects if isinstance(m,unreal.StaticMesh)]
    if len(meshes)!=1:
        raise RuntimeError("mesh_count")
    mesh=meshes[0]
    log.append("imported "+mesh.get_path_name())
    return mesh,objects


def main():
    global capture, handle, report, started
    publish("checking")
    if not engine.startswith("5.5."):
        publish("failed","version_mismatch")
        return
    required = ["AssetImportTask","FbxImportUI","EditorActorSubsystem","EditorAssetSubsystem",
                "StaticMeshEditorSubsystem","UnrealEditorSubsystem","LevelEditorSubsystem","AutomationLibrary","EditorPythonScripting"]
    if not all(hasattr(unreal,tool) for tool in required):
        publish("failed","tools_missing")
        return
    level=unreal.get_editor_subsystem(unreal.LevelEditorSubsystem)
    if not level.new_level("/Game/SocratesPreview"):
        publish("failed","test_level_failed")
        return
    world=unreal.get_editor_subsystem(unreal.UnrealEditorSubsystem).get_editor_world()
    actors=unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
    if not world or not actors:
        publish("failed","not_connected")
        return
    publish("importing")
    mesh,objects=import_mesh(world)
    location=unreal.Vector(0,0,0)
    actor=actors.spawn_actor_from_object(mesh,location)
    if not actor:
        raise RuntimeError("placement_failed")
    actor.set_actor_label("SocratesValidation")
    center,extent=actor.get_actor_bounds(False)
    height=extent.z*2
    camera_position=unreal.Vector(-max(280,height*2),max(125,height),165)
    rotation=unreal.MathLibrary.find_look_at_rotation(camera_position,center)
    camera=actors.spawn_actor_from_class(unreal.CameraActor,camera_position,rotation)
    camera.get_component_by_class(unreal.CameraComponent).set_field_of_view(64)
    light=actors.spawn_actor_from_class(unreal.PointLight,unreal.Vector(-150,100,240))
    light.get_component_by_class(unreal.PointLightComponent).set_intensity(12500)
    collision=unreal.get_editor_subsystem(unreal.StaticMeshEditorSubsystem).get_simple_collision_count(mesh)
    materials=[str(m.get_editor_property("material_slot_name")) for m in mesh.get_editor_property("static_materials")]
    component=actor.get_component_by_class(unreal.StaticMeshComponent)
    report=dict(engine=engine,asset=mesh.get_path_name(),actor=actor.get_actor_label(),meshCount=1,
                dimensions=xyz(extent*2.0),origin=xyz(actor.get_actor_location()),camera=xyz(camera_position),
                center=xyz(center),upVector=xyz(actor.get_actor_up_vector()),
                materials=materials,collision=collision,visible=bool(component.is_visible() and height>0),
                up="+Z",textures=[a.get_path_name() for a in objects if isinstance(a,unreal.Texture)],
                screenshot=False,digest=config["digest"])
    publish("capturing")
    unreal.EditorPythonScripting.set_keep_python_script_alive(True)
    started=time.monotonic()
    capture=unreal.AutomationLibrary.take_high_res_screenshot(1280,720,str(ROOT/"view.png"),camera)
    handle=unreal.register_slate_post_tick_callback(tick)


try:
    main()
except Exception as error:
    unreal.log_error(str(error))
    publish("partial" if report else "failed","editor_error")
    if hasattr(unreal,"EditorPythonScripting"):
        unreal.EditorPythonScripting.set_keep_python_script_alive(False)
