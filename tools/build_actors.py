"""Original animated actors as skinned GLBs (same container ActionMeshV2 writes: one glTF skin + clips).
    python tools/build_actors.py   ->  exports/actors/sheep.glb  (clips: Graze, Walk, Look)"""
import math
import os
import random
import sys

import bpy
import bmesh
from mathutils import Matrix, Vector, noise

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_greybox as gb  # noqa: E402

random.seed(4)
WOOL, FACE, LEG, PINK, EYE = (.86, .80, .68), (.10, .08, .07), (.08, .065, .055), (.45, .22, .2), (.9, .88, .8)
# +Y Blender = forward (glTF -Z)
BONES = {  # name: (head, tail, parent)
    "body": ((0, -.25, .62), (0, .25, .62), None),
    "neck": ((0, .32, .72), (0, .55, .86), "body"),
    "head": ((0, .55, .86), (0, .78, .80), "neck"),
    "tail": ((0, -.48, .68), (0, -.62, .55), "body"),
    "leg_fl": ((-.15, .26, .45), (-.15, .26, .02), "body"), "leg_fr": ((.15, .26, .45), (.15, .26, .02), "body"),
    "leg_bl": ((-.15, -.27, .45), (-.15, -.27, .02), "body"), "leg_br": ((.15, -.27, .45), (.15, -.27, .02), "body"),
}


def build():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.fps = 24
    bm = bmesh.new()
    col = bm.loops.layers.float_color.new("Col")
    bone_id = bm.verts.layers.int.new("bone")
    names = list(BONES)

    def part(center, size, bone, color, sub=2, lump=0.0, rot=None):
        geom = bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=1)["verts"]
        M = Matrix.Translation(center) @ (rot or Matrix.Identity(4)) @ Matrix.Diagonal((*size, 1))
        for v in geom:
            k = 1 + lump * noise.noise(v.co * 3.1 + Vector((center[1] * 9, 0, 0)))
            v.co = M @ (v.co * k)
            v[bone_id] = names.index(bone)
        for f in {f for v in geom for f in v.link_faces}:
            j = random.uniform(.93, 1.05) * (.72 + .28 * min(1, max(0, (f.calc_center_median().z - .25) / .5)) if lump else 1)
            for l in f.loops:
                l[col] = (*(c * j for c in color), 1)

    part((0, -.02, .66), (.30, .47, .29), "body", WOOL, 3, .35)
    part((0, .34, .78), (.17, .2, .19), "neck", WOOL, 2, .3)
    part((0, .66, .84), (.095, .17, .105), "head", FACE, 2, 0, Matrix.Rotation(-.35, 4, "X"))
    part((0, .57, .95), (.12, .11, .08), "head", WOOL, 2, .3)
    for sx in (-1, 1):
        part((sx * .16, .56, .9), (.085, .03, .04), "head", FACE, 1, 0, Matrix.Rotation(sx * .45, 4, "Y"))
        part((sx * .078, .70, .885), (.018, .022, .022), "head", EYE, 1)
    part((0, -.55, .64), (.07, .09, .11), "tail", WOOL, 2, .3)
    for n in ("leg_fl", "leg_fr", "leg_bl", "leg_br"):
        h = BONES[n][0]
        part((h[0], h[1], .235), (.047, .052, .235), n, LEG, 2)
    me = bpy.data.meshes.new("Sheep")
    bm.verts.index_update()
    groups = [names[v[bone_id]] for v in bm.verts]
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = False
    ob = bpy.data.objects.new("Sheep", me)
    s.collection.objects.link(ob)
    m = bpy.data.materials.new("GB_Actor")
    a = m.node_tree.nodes.new("ShaderNodeVertexColor"); a.layer_name = "Col"
    bs = m.node_tree.nodes["Principled BSDF"]
    m.node_tree.links.new(a.outputs["Color"], bs.inputs["Base Color"]); bs.inputs["Roughness"].default_value = .95
    me.materials.append(m)
    arm = bpy.data.objects.new("SheepRig", bpy.data.armatures.new("SheepRig"))
    s.collection.objects.link(arm)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode="EDIT")
    for n, (h, t, p) in BONES.items():
        e = arm.data.edit_bones.new(n)
        e.head, e.tail = h, t
        if p: e.parent = arm.data.edit_bones[p]
    bpy.ops.object.mode_set(mode="OBJECT")
    for n in BONES:
        g = ob.vertex_groups.new(name=n)
        g.add([i for i, b in enumerate(groups) if b == n], 1, "REPLACE")
    ob.modifiers.new("Armature", "ARMATURE").object = arm
    ob.parent = arm

    def clip(name, frames, fn):
        arm.animation_data_create()
        arm.animation_data.action = bpy.data.actions.new(name)
        for f in range(0, frames + 1, 4):
            pose = fn(2 * math.pi * f / frames)
            for n in BONES:
                pb = arm.pose.bones[n]
                pb.rotation_mode = "QUATERNION"
                rx, rz, dz = pose.get(n, (0, 0, 0))
                # rotate about armature-space X / Z through the bone head
                R = Matrix.Rotation(rz, 3, "Z") @ Matrix.Rotation(rx, 3, "X")
                B = pb.bone.matrix_local.to_3x3()
                pb.rotation_quaternion = (B.inverted() @ R @ B).to_quaternion()
                pb.location = B.inverted() @ Vector((0, 0, dz))
                pb.keyframe_insert("rotation_quaternion", frame=f)
                pb.keyframe_insert("location", frame=f)
        tr = arm.animation_data.nla_tracks.new(); tr.name = name
        tr.strips.new(name, 0, arm.animation_data.action).name = name
        arm.animation_data.action = None

    S = math.sin
    clip("Graze", 96, lambda t: {"neck": (-.95 + .05 * S(3 * t), .12 * S(t), 0), "head": (-.35 + .1 * S(6 * t), 0, 0), "tail": (0, .5 * S(4 * t), 0)})
    clip("Look", 96, lambda t: {"neck": (.08 * S(t), .35 * S(t), 0), "head": (.05 * S(2 * t), .3 * S(t), 0), "tail": (0, .3 * S(3 * t), 0), "body": (0, 0, .004 * S(2 * t))})
    A = .48
    clip("Walk", 24, lambda t: {"leg_fl": (A * S(t), 0, 0), "leg_br": (A * S(t), 0, 0), "leg_fr": (-A * S(t), 0, 0), "leg_bl": (-A * S(t), 0, 0),
                                "body": (.02 * S(2 * t), 0, .012 * S(2 * t)), "neck": (.07 * S(2 * t), 0, 0), "head": (-.05 * S(2 * t), 0, 0), "tail": (0, .25 * S(2 * t), 0)})
    d = os.path.join(gb.EXPORTS, "actors")
    os.makedirs(d, exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=os.path.join(d, "sheep.glb"), export_format="GLB", export_yup=True, export_animations=True,
                              export_animation_mode="NLA_TRACKS", export_vertex_color="MATERIAL")


build()
