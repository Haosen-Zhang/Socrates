"""Socrates asset foundry. A self-contained mesh in metres, a reusable master, and a collision hull."""
import bpy
import bmesh
import json
import hashlib
import math
from mathutils import Vector
from pathlib import Path

root = Path.cwd()
recipe = json.loads((root / "recipe.json").read_text(encoding="utf8"))
H, W = recipe["height"], recipe["width"]
if not .6 <= H <= 4 or not .18 <= W <= 1.4 or not .14 <= W/H <= .65:
    raise ValueError("invalid_proportions")
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.unit_settings.system = 'METRIC'
scene.unit_settings.scale_length = 1
verts, faces, slots = [], [], []
# Local XY distances scale with the shade. The origin stays centred on the bottom face.
def profile(points, material=0, segments=8, offset=(0,0)):
    rings = []
    for z, radius in points:
        ring = []
        for k in range(segments):
            a = (k + .5) * math.tau / segments
            r = W * radius / math.cos(math.pi/segments)
            ring.append(len(verts))
            verts.append((r*math.cos(a)+offset[0]*W, r*math.sin(a)+offset[1]*W, H*z))
        rings.append(ring)
    start = len(faces)
    faces.append(list(reversed(rings[0])))
    for bottom, top in zip(rings, rings[1:]):
        for i in range(segments):
            j = (i+1) % segments
            faces.append([bottom[i],bottom[j],top[j],top[i]])
    faces.append(rings[-1])
    slots.extend([material]*(len(faces)-start))


profile([(0,.65),(.025,.67),(.055,.67),(.085,.55),(.1,.54)],0,4)
profile([(.10,.47),(.12,.49),(.15,.35),(.18,.31),(.205,.24)])
profile([(.205,.235),(.235,.25),(.255,.21),(.455,.17),(.47,.25),(.50,.28)])
profile([(.258,.218),(.27,.218)],1)
profile([(.433,.19),(.445,.19)],1)
profile([(.50,.31),(.54,.56),(.55,.64),(.58,.64),(.59,.53)],0,4)
profile([(.59,.505),(.60,.505)],1,4)
profile([(.60,.46),(.779,.46)],2,4)
for x in (-.462,.462):
    for y in (-.462,.462):
        profile([(.60,.048),(.78,.048)],0,4,(x,y))
for z in (.628,.746):
    profile([(z,.47),(z+.007,.47)],1,4)
for sign in (-1,1):
    for side in (-.24,0,.24):
        for off in [(side,sign*.467),(sign*.467,side)]:
            profile([(.6,.012),(.78,.012)],1,4,off)
profile([(.779,.53),(.795,.53)],0,4)
profile([(.795,.65),(.806,.82),(.815,.82)],1,4)
profile([(.815,.86),(.83,.86),(.835,.79),(.85,.56),(.91,.22),(.922,.19)],0,4)
profile([(.922,.18),(.936,.19),(.949,.14)],1)
profile([(.949,.085),(.966,.124),(.983,.094),(1,.012)],0,12)

def material(name,color,metal=0.0):
    m=bpy.data.materials.new(name)
    m.use_nodes=True
    m.diffuse_color=(*color,1)
    node=m.node_tree.nodes.get("Principled BSDF")
    node.inputs["Base Color"].default_value=(*color,1)
    node.inputs["Metallic"].default_value=metal
    node.inputs["Roughness"].default_value=.37 if metal else .76
    return m,node


def link(name,data):
    obj=bpy.data.objects.new(name,data)
    scene.collection.objects.link(obj)
    return obj


name="SocratesLantern"
mesh=bpy.data.meshes.new(name)
mesh.from_pydata(verts,[],faces)
mesh.update()
obj=link(name,mesh)
obj["socrates_recipe"]=json.dumps(recipe,sort_keys=True)
obj["anchor"]="bottom_center"
bpy.context.view_layer.objects.active=obj
obj.select_set(True)
grey,_=material("Blockout",(.45,.45,.45))
for _ in range(3):
    mesh.materials.append(grey)
for face, slot in zip(mesh.polygons, slots):
    face.material_index=slot
bpy.ops.object.mode_set(mode="EDIT")
bpy.ops.mesh.select_all(action="SELECT")
bpy.ops.uv.smart_project(angle_limit=math.radians(50),island_margin=.006)
bpy.ops.object.mode_set(mode="OBJECT")
bevel=obj.modifiers.new("Chiselled edges","BEVEL")
bevel.width=min(.004,H*.0018)
bevel.segments=2
bevel.limit_method='ANGLE'
bpy.ops.object.modifier_apply(modifier=bevel.name)
bpy.ops.wm.save_as_mainfile(filepath=str(root/"blockout.blend"),check_existing=False)
mesh=obj.data
stone,_=material("Basalt",tuple(recipe["stone"]))
bronze,_=material("Bronze",(.36,.164,.049),.76)
paper,shader=material("Amber",(.95,.39,.065))
shader.inputs["Emission Color"].default_value=(1,.32,.043,1)
shader.inputs["Emission Strength"].default_value=recipe["emission"]
for i, m in enumerate((stone,bronze,paper)):
    mesh.materials[i]=m
mesh.update()

def inspect(o):
    bpy.context.view_layer.update()
    bm=bmesh.new()
    bm.from_mesh(o.data)
    manifold=all(e.is_manifold and e.is_contiguous for e in bm.edges)
    normals=all(f.normal.length>.99 and f.calc_area()>1e-12 for f in bm.faces) and bm.calc_volume(signed=True)>0
    volume=bm.calc_volume()
    bm.free()
    mat=[m.name for m in o.data.materials]
    uv=o.data.uv_layers.active
    valid=bool(uv and len(uv.data)==len(o.data.loops) and all(math.isfinite(c) for v in uv.data for c in v.uv))
    box=[o.matrix_world@Vector(p) for p in o.bound_box]
    return dict(name=o.name,vertices=len(o.data.vertices),faces=len(o.data.polygons),manifold=manifold,
                normals=normals,volume=volume,uv=valid,materials=mat,
                origin=list(o.matrix_world.translation),bounds=[[fn(v[i] for v in box) for i in range(3)] for fn in (min,max)],
                dimensions=list(o.dimensions),units="metres",up="+Z",
                missingTextures=[i.name for i in bpy.data.images if i.source=="FILE" and not i.packed_file and i.filepath and not Path(bpy.path.abspath(i.filepath)).exists()])


# One convex collision box. The FBX exporter uses scene units, with Z up and -Y forward.
bpy.ops.mesh.primitive_cube_add(size=1,location=(0,0,H/2))
hull=bpy.context.object
hull.name="UCX_"+name+"_00"
hull.dimensions=(W*1.31,W*1.31,H)
bpy.ops.object.transform_apply(location=True,rotation=True,scale=True)
hull.hide_render=True
hull.display_type="WIRE"
obj.select_set(True)
bpy.context.view_layer.objects.active=obj
before=inspect(obj)
bpy.ops.export_scene.fbx(filepath=str(root/"lantern.fbx"),use_selection=True,object_types={"MESH"},
                         axis_forward="-Y",axis_up="Z",apply_unit_scale=True,apply_scale_options="FBX_SCALE_UNITS",
                         use_mesh_modifiers=True,bake_anim=False,mesh_smooth_type="FACE",path_mode="STRIP")
instance=link("Linked example",mesh)
instance.location.x=2*H
instance.hide_render=True
instance.hide_set(True)
floor=material("Stage",(.048,.069,.11))[0]
bpy.ops.mesh.primitive_plane_add(size=H*200,location=(0,0,-.001))
bpy.context.object.data.materials.append(floor)
scene.world=bpy.data.worlds.new("Night")
scene.world.color=(.075,.115,.24)
scene.render.engine="CYCLES"
scene.cycles.samples=16
scene.cycles.seed=1
scene.cycles.use_denoising=False
scene.render.resolution_x=512
scene.render.resolution_y=600
scene.render.resolution_percentage=100
scene.render.image_settings.file_format="PNG"
camera=link("Inspection",bpy.data.cameras.new("Camera"))
scene.camera=camera
camera.data.type='ORTHO'
camera.data.ortho_scale=max(H,W*2.1)*1.28
def point(o):
    o.rotation_euler=(Vector((0,0,H*.49))-o.location).to_track_quat("-Z","Y").to_euler()
for i,(xyz,color,power) in enumerate([((-1,-1,2),(1,.76,.54),95),((1,1,1.45),(.47,.67,1),135),((1,-1,.65),(.45,.52,1),32)]):
    light=link("Area",bpy.data.lights.new("Softbox","AREA"))
    light.location=Vector(xyz)*H
    light.data.color=color
    light.data.energy=power*H*H
    light.data.size=H
    point(light)
views={}
for filename,xyz in [("front",(0,-2,.52)),("side",(2,0,.92)),("preview",(1.32,-2,1.2))]:
    camera.location=Vector(xyz)*H
    point(camera)
    scene.render.filepath=str(root/(filename+".png"))
    bpy.ops.render.render(write_still=True)
    views[filename]=[list(r) for r in camera.matrix_world]
scene.render.filepath="//preview.png"
bpy.ops.wm.save_as_mainfile(filepath=str(root/"lantern.blend"),check_existing=False)
bpy.ops.wm.open_mainfile(filepath=str(root/"lantern.blend"),load_ui=False,use_scripts=False)
master=bpy.data.objects[name]
reopened=inspect(master)
linked=master.data==bpy.data.objects["Linked example"].data
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=str(root/"lantern.fbx"),use_custom_normals=True)
after=inspect(bpy.data.objects[name])
collision=bool(bpy.data.objects.get("UCX_"+name+"_00"))
bpy.ops.wm.save_as_mainfile(filepath=str(root/"roundtrip.blend"),check_existing=False)
report=dict(blender=bpy.app.version_string,recipe=recipe,original=before,reopened=reopened,exchange=after,
            linked=linked,collision=collision,views=views,unitScale=1,forward="-Y",frame=1,resolution=[512,600],
            exposure=0,view=bpy.context.scene.view_settings.view_transform,
            rebuild=["Basalt","Bronze","Amber emission"],textures=[])
(root/"report.json").write_text(json.dumps(report,allow_nan=False),encoding="utf8")
def sha(file):
    return hashlib.sha256((root/file).read_bytes()).hexdigest()
receipt={f:sha(f) for f in ["recipe.json","report.json","lantern.blend","blockout.blend","roundtrip.blend","lantern.fbx","preview.png","front.png","side.png"]}
(root/"done.tmp").write_text(json.dumps(receipt),encoding="utf8")
(root/"done.tmp").replace(root/"receipt.json")
