"""Run using blender -b --factory-startup --python scripts/studio/fixture.py -- new.blend"""
import bpy
import math
import sys
from pathlib import Path
from mathutils import Vector

target = Path(sys.argv[-1]).absolute()
if target.exists() or target.suffix != ".blend":
    raise ValueError("Choose an unused .blend path")
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.resolution_x, scene.render.resolution_y = 960, 510
world = scene.world = bpy.data.worlds.new("Blue hour")
world.color = (0.022, 0.049, 0.14)


def material(name, color, emission=0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bs = m.node_tree.nodes.get("Principled BSDF")
    bs.inputs["Base Color"].default_value = (*color,1)
    if emission:
        bs.inputs["Emission Color"].default_value = (*color,1)
        bs.inputs["Emission Strength"].default_value = emission
    return m


stone = material("Basalt", (.19,.24,.33))
path = material("Slate", (.35,.43,.55))
wood = material("Lacquer", (.65,.09,.038))


def block(x,y,z,w,d,h,mat):
    bpy.ops.mesh.primitive_cube_add(size=1,location=(x,y,z))
    o = bpy.context.object
    o.scale = (w,d,h)
    o.data.materials.append(mat)
    return o


block(0,7,-.2,65,70,.25,stone)
for i in range(20):
    block(0,i-4,0,3.8,.94,.12,path)
for x in (-1,1):
    block(1.5*x,10,2.1,.36,.44,4.2,wood)
    block(1.5*x,10,.32,.62,.66,.55,stone)
    for i,y in enumerate([0,3,6,9,12]):
        p = x * 2.36
        block(p,y,.55,.3,.3,1,stone)
        block(p,y,1,.8,.8,.12,stone)
        shade=block(p,y,1.36,.49,.49,.61,material("Amber",(1,.43,.1),5))
        block(p,y,1.72,.88,.88,.16,stone)
        block(p,y,1.86,.58,.58,.16,stone)
        bpy.ops.object.light_add(type='POINT',location=(p-.36*x,y-.28,1.3))
        lamp=bpy.context.object
        lamp.data.energy = 110
        lamp.data.color=(1,.42,.12)
        lamp.data.shadow_soft_size=.36
        shade["paired_light"]=lamp.name
for z,w,h in [(3.6,4.3,.16),(4.32,5.2,.37),(4.61,5.7,.21)]:
    block(0,10,z,w,.59,h,wood if z<4.6 else stone)
bpy.ops.object.light_add(type="SUN",rotation=(.45,-.4,.5))
bpy.context.object.data.energy=1.35
bpy.context.object.data.color=(.46,.61,1)
bpy.ops.object.camera_add(location=(0,-6.4,1.65))
scene.camera=bpy.context.object
scene.camera.rotation_euler=(Vector((0,9,1.96))-scene.camera.location).to_track_quat('-Z','Y').to_euler()
scene.camera.data.lens=34
bpy.ops.wm.save_as_mainfile(filepath=str(target))
