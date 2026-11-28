"""
Blender (headless) script: turns the raw Sketchfab GLBs into part-grouped GLBs.

The raw H2 is split by *material*, not by part, and its node names are
generic (Object_8 ... Object_100). This script:
  1. joins meshes into semantic part groups (see BIKE_GROUPS / HELMET_GROUPS),
  2. splits three merged meshes by loose parts and classifies each piece by
     its position (seat out of the engine mesh, swingarm out of the frame
     mesh, tank / front fairing / tail out of the bodywork mesh),
  3. sets every part's origin to its bounding-box centre (so wheels spin on
     their axle and labels anchor to the part),
  4. exports one object per part, named PART_<id>.

Blender axes after glTF import: X = length (front of bike is -X),
Y = width, Z = up. Measured from the raw model with scripts/inspect-glb.mjs.

Usage:
  blender -b -P scripts/blender/build_parts.py -- bike   <in.glb> <out.glb>
  blender -b -P scripts/blender/build_parts.py -- helmet <in.glb> <out.glb>
"""
import sys
import bpy
from mathutils import Vector

kind, src, dst = sys.argv[sys.argv.index("--") + 1:][:3]

# Raw node name -> part id. Anything not listed falls into FALLBACK.
BIKE_GROUPS = {
    "front_wheel": ["Object_47", "Object_53", "Object_35"],  # tyre, rim, disc
    "rear_wheel": ["Object_41", "Object_59", "Object_29"],  # tyre, rim, sprocket
    "front_fork": ["Object_88"],
    "cockpit": ["Object_70", "Object_72", "Object_74", "Object_76", "Object_78",
                "Object_56", "Object_23", "Object_14", "Object_20", "Object_86",
                "Object_26"],  # bars, mirrors, lights, controls
    "exhaust": ["Object_67", "Object_44", "Object_65"],
    "chain": ["Object_32"],
    "engine": ["Object_92"],
    "tail": ["Object_17"],  # tail light
    "frame": ["Object_84", "Object_90", "Object_97", "Object_62", "Object_50",
              "Object_8", "Object_11"],
}
BIKE_FALLBACK = "frame"


def bbox(o):
    pts = [o.matrix_world @ Vector(c) for c in o.bound_box]
    mn = Vector([min(p[i] for p in pts) for i in range(3)])
    mx = Vector([max(p[i] for p in pts) for i in range(3)])
    return (mn + mx) / 2, mx - mn


# Classifiers for loose pieces of merged meshes: (centre, size) -> part id.
def classify_bodywork(c, s):  # Object_81, the whole painted body
    if c.x < -0.30:
        return "front_fairing"
    if c.z > 0.65 and -0.35 <= c.x <= 0.30:
        return "tank"
    if c.x > 0.30 and c.z > 0.45:
        return "tail"
    return "side_panels"  # side covers, belly pan, rear hugger


def classify_glass(c, s):  # Object_38: windscreen + tail lens
    return "front_fairing" if c.x < 0 else "tail"


def classify_frame(c, s):  # Object_95: frame + swingarm + subframe bits
    return "swingarm" if (c.x > 0.15 and c.z < 0.48) else "frame"


def classify_engine(c, s):  # Object_100: engine covers + seat
    return "seat" if (c.z > 0.6 and 0.15 < c.x < 0.6 and s.x > 0.3) else "engine"


BIKE_SPLITS = {
    "Object_81": classify_bodywork,
    "Object_38": classify_glass,
    "Object_95": classify_frame,
    "Object_100": classify_engine,
}

# Helmet node names have a material suffix; match on the prefix before it.
HELMET_GROUPS = {
    "shell": ["mmm", "hhh", "nich", "low_poly"],
    "peak": ["upper_back5", "pPlane25", "pPlane26", "pPlane27", "pPlane28",
             "x1", "polySurface16", "button3", "button5"],
    "vents": ["polySurface33", "polySurface34", "polySurface23", "polySurface20",
              "polySurface35", "pCube1", "low_poly1"],
    "padding": ["cus1", "cuson5", "cuson7", "cus_24", "polySurface28", "polySurface30"],
}
HELMET_FALLBACK = "shell"


def helmet_part(name):
    # longest prefix wins so "low_poly1" is not caught by "low_poly"
    best, best_len = HELMET_FALLBACK, 0
    for part, prefixes in HELMET_GROUPS.items():
        for p in prefixes:
            if name.startswith(p + "_") and len(p) > best_len:
                best, best_len = part, len(p)
    return best


def select_only(objs):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]


bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)

# Bake all parent transforms into the meshes, then drop the empty hierarchy.
meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
for o in meshes:
    mw = o.matrix_world.copy()
    o.parent = None
    o.matrix_world = mw
select_only(meshes)
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
for o in list(bpy.context.scene.objects):
    if o.type != "MESH":
        bpy.data.objects.remove(o)

assign = {}  # object -> part id
if kind == "bike":
    lookup = {n: part for part, names in BIKE_GROUPS.items() for n in names}
    for o in list(meshes):
        if o.name in BIKE_SPLITS:
            select_only([o])
            bpy.ops.object.mode_set(mode="EDIT")
            bpy.ops.mesh.select_all(action="SELECT")
            bpy.ops.mesh.separate(type="LOOSE")
            bpy.ops.object.mode_set(mode="OBJECT")
            fn = BIKE_SPLITS[o.name]
            for piece in list(bpy.context.selected_objects):
                assign[piece] = fn(*bbox(piece))
        else:
            assign[o] = lookup.get(o.name, BIKE_FALLBACK)
else:
    for o in meshes:
        assign[o] = helmet_part(o.name)

# Join each group into one object, origin at its bounds centre.
groups = {}
for o, part in assign.items():
    groups.setdefault(part, []).append(o)
for part, objs in sorted(groups.items()):
    select_only(objs)
    if len(objs) > 1:
        bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    obj.name = obj.data.name = f"PART_{part}"
    bpy.ops.object.origin_set(type="ORIGIN_GEOMETRY", center="BOUNDS")
    c, s = bbox(obj)
    tris = sum(len(p.vertices) - 2 for p in obj.data.polygons)
    print(f"PART {part:14s} tris {tris:7d} centre ({c.x:+.2f},{c.y:+.2f},{c.z:+.2f}) size ({s.x:.2f},{s.y:.2f},{s.z:.2f})")

bpy.ops.export_scene.gltf(filepath=dst, export_format="GLB", export_apply=True,
                          export_yup=True, export_extras=False)
print("EXPORTED", dst)
