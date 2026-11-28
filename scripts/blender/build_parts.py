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
  4. (bike) removes the original maker's badges and lettering, and puts
     Unbolted decals in their place (see BADGE_RULES / DECALS);
     (bike) swaps the flat placeholder discs for modelled brake rotors and
     a toothed sprocket (see BRAKES);
     (bike) splits the lamp, glass and exhaust materials into a smoked
     screen, lit headlight and tail light, blinkers, mirrors and chrome
     (see LIGHTS);
     (helmet) paints the maker's logo and sticker out of its textures
     (helmet_debrand.py),
  5. exports one object per part, named PART_<id>.

Blender axes after glTF import: X = length (front of bike is -X),
Y = width, Z = up. Measured from the raw model with scripts/inspect-glb.mjs.

Usage:
  blender -b -P scripts/blender/build_parts.py -- bike   <in.glb> <out.glb>
  blender -b -P scripts/blender/build_parts.py -- helmet <in.glb> <out.glb>
"""
import os
import sys
import bmesh
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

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


# ---------------------------------------------------------------------------
# Badges. The source model carries the real maker's raised lettering and
# emblem as small loose pieces of geometry. They are deleted, then Unbolted
# decals are projected onto the same spots. Coordinates are Blender world
# space (X length, front is -X; Y width, centre line Y = -0.048; Z up), found
# by highlighting the pieces in a render. Checked: only badge pieces match.
YC = -0.048
BADGE_RULES = [
    # (x0, x1, min |y - YC|, z0, z1): pieces under 4.5 cm inside the box
    (-0.16, 0.0, 0.14, 0.80, 0.87),  # tank lettering, both sides
    (0.54, 0.68, 0.12, 0.76, 0.83),  # tail lettering and plate, both sides
]


def is_badge(c, s):
    if max(s) > 0.045:
        return False
    if c.x < -0.74 and abs(c.y - YC) < 0.02 and 0.74 < c.z < 0.77:
        return True  # round emblem on the nose
    return any(x0 < c.x < x1 and abs(c.y - YC) >= ym and z0 < c.z < z1
               for x0, x1, ym, z0, z1 in BADGE_RULES)


def remove_badges(obj):
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    M = obj.matrix_world
    seen, doomed = set(), []
    for f in bm.faces:
        if f.index in seen:
            continue
        stack, isl = [f], []
        seen.add(f.index)
        while stack:
            g = stack.pop()
            isl.append(g)
            for e in g.edges:
                for h in e.link_faces:
                    if h.index not in seen:
                        seen.add(h.index)
                        stack.append(h)
        pts = [M @ v.co for g in isl for v in g.verts]
        mn = Vector([min(p[i] for p in pts) for i in range(3)])
        mx = Vector([max(p[i] for p in pts) for i in range(3)])
        if is_badge((mn + mx) / 2, mx - mn):
            doomed.extend(isl)
    if doomed:
        bmesh.ops.delete(bm, geom=doomed, context="FACES")
        bm.to_mesh(obj.data)
        obj.data.update()
    bm.free()
    return len(doomed)


def decal_material(name, image_file):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = bpy.data.images.load(os.path.join(ROOT, "models-src", "decals", image_file))
    tex.extension = "EXTEND"  # the image has a transparent border
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(tex.outputs["Alpha"], bsdf.inputs["Alpha"])
    bsdf.inputs["Roughness"].default_value = 0.3
    bsdf.inputs["Metallic"].default_value = 0.0
    if hasattr(mat, "surface_render_method"):
        mat.surface_render_method = "BLENDED"
    mat.blend_method = "BLEND"
    return mat


# Decals: (part, material, centre, view direction (from the surface towards
# the viewer), width, height). The decal is a copy of the surface faces under
# the rectangle, lifted 0.8 mm and UV-mapped by a flat projection.
# Deliberately minimal: just the wordmark on the tail, the tank and nose stay clean.
DECALS = [
    ("tail", "UB_Wordmark", (0.605, YC - 0.16, 0.795), (0, -1, 0.1), 0.15, 0.0375),
    ("tail", "UB_Wordmark", (0.605, YC + 0.16, 0.795), (0, 1, 0.1), 0.15, 0.0375),
]


def add_decal(obj, mat, centre, view, w, h, lift=0.0008):
    centre, view = Vector(centre), Vector(view).normalized()
    up0 = Vector((0, 0, 1))
    right = view.cross(up0).normalized() * -1  # viewer's right, so the image is not mirrored
    up = right.cross(view).normalized() * -1
    # world-space copy of the mesh for ray casts
    src = bmesh.new()
    src.from_mesh(obj.data)
    src.transform(obj.matrix_world)
    src.faces.ensure_lookup_table()
    bvh = BVHTree.FromBMesh(src)
    hit = set()
    n = 48
    for i in range(n + 1):
        for j in range(n + 1):
            u = (i / n - 0.5) * w * 1.15
            v = (j / n - 0.5) * h * 1.15
            origin = centre + right * u + up * v + view * 0.3
            loc, nrm, idx, dist = bvh.ray_cast(origin, -view, 0.6)
            if idx is not None and nrm.dot(view) > 0.2:
                hit.add(idx)
    out = bmesh.new()
    vmap = {}
    inv = obj.matrix_world.inverted()
    for idx in hit:
        f = src.faces[idx]
        vs = []
        for v in f.verts:
            if v.index not in vmap:
                vmap[v.index] = out.verts.new(inv @ (v.co + v.normal * lift))
            vs.append(vmap[v.index])
        try:
            out.faces.new(vs)
        except ValueError:
            pass
    uv = out.loops.layers.uv.new("UVMap")
    for f in out.faces:
        for loop in f.loops:
            p = obj.matrix_world @ loop.vert.co - centre
            loop[uv].uv = (p.dot(right) / w + 0.5, p.dot(up) / h + 0.5)
    me = bpy.data.meshes.new(mat.name)
    out.to_mesh(me)
    out.free()
    src.free()
    piece = bpy.data.objects.new(mat.name, me)
    piece.matrix_world = obj.matrix_world.copy()
    bpy.context.scene.collection.objects.link(piece)
    piece.data.materials.append(mat)
    select_only([obj, piece])
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.join()
    return len(hit)


if kind == "bike":
    parts = {o.name[5:]: o for o in bpy.context.scene.objects if o.name.startswith("PART_")}
    removed = sum(remove_badges(o) for o in parts.values())
    print(f"BADGES removed {removed} faces")
    mats = {"UB_Wordmark": decal_material("UB_Wordmark", "wordmark.png")}
    for part, mname, c, v, w, h in DECALS:
        print(f"DECAL {mname} on {part}: {add_decal(parts[part], mats[mname], c, v, w, h)} faces")


# ---------------------------------------------------------------------------
# Brakes and sprocket. The source model has flat solid plates here: one in the
# middle of the front wheel (Vt_Liu.009) and one as the rear sprocket
# (Vt_Liu.020). They are replaced by real-looking parts built from 2D profiles
# (curves with holes, extruded): twin drilled floating rotors up front, a
# toothed, lightened sprocket at the back. Measured from the model: front
# plate r 0.1485 at y -0.0474 (fork legs leave +-0.075 from the wheel centre
# line), rear plate r 0.104 at y -0.1713.
import math as _m


def _circle(cx, cy, r, n):
    return [(cx + r * _m.cos(2 * _m.pi * i / n), cy + r * _m.sin(2 * _m.pi * i / n)) for i in range(n)]


def hw_material(name, rgb, metal, rough):
    mat = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    mat.use_nodes = True
    b = mat.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*rgb, 1)
    b.inputs["Metallic"].default_value = metal
    b.inputs["Roughness"].default_value = rough
    return mat


def profile_solid(name, loops, thickness, mat, centre, rot_z=0.0):
    """loops: 2D polygons, filled even-odd (a loop inside another is a hole).
    The result stands in the XZ plane (axis along Y) at centre."""
    cu = bpy.data.curves.new(name, "CURVE")
    cu.dimensions = "2D"
    cu.fill_mode = "BOTH"
    cu.extrude = thickness / 2
    cu.resolution_u = 1
    for loop in loops:
        sp = cu.splines.new("POLY")
        sp.points.add(len(loop) - 1)
        for i, (x, y) in enumerate(loop):
            sp.points[i].co = (x, y, 0, 1)
        sp.use_cyclic_u = True
    ob = bpy.data.objects.new(name, cu)
    bpy.context.scene.collection.objects.link(ob)
    select_only([ob])
    bpy.ops.object.convert(target="MESH")
    ob = bpy.context.view_layer.objects.active
    ob.data.materials.append(mat)
    ob.rotation_euler = (_m.pi / 2, 0, 0)
    ob.location = centre
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return ob


def rotor(centre, R, mats):
    holes = []
    for row, rr in enumerate((0.77, 0.89)):
        holes += [
            _circle(rr * R * _m.cos(a), rr * R * _m.sin(a), 0.024 * R, 10)
            for a in [2 * _m.pi * (i + 0.5 * row) / 30 for i in range(30)]]
    ring = profile_solid("rotor_ring", [_circle(0, 0, R, 120), _circle(0, 0, 0.665 * R, 96)] + holes,
                         0.0055, mats["rotor"], centre)
    carrier = profile_solid(
        "rotor_carrier",
        [_circle(0, 0, 0.675 * R, 96), _circle(0, 0, 0.19 * R, 32)]
        + [_circle(0.44 * R * _m.cos(a), 0.44 * R * _m.sin(a), 0.13 * R, 24)
           for a in [2 * _m.pi * i / 6 for i in range(6)]],
        0.0045, mats["carrier"], centre)
    buttons = [profile_solid("rotor_button", [_circle(0.67 * R * _m.cos(a), 0.67 * R * _m.sin(a), 0.035 * R, 14)],
                             0.009, mats["button"], centre)
               for a in [2 * _m.pi * (i + 0.5) / 10 for i in range(10)]]
    return [ring, carrier] + buttons


def sprocket(centre, R, mats, teeth=42):
    outline = []
    for i in range(teeth):
        a0 = 2 * _m.pi * i / teeth
        step = 2 * _m.pi / teeth
        for f, r in ((0.0, 0.925), (0.22, 0.925), (0.36, 1.0), (0.64, 1.0), (0.78, 0.925)):
            outline.append((r * R * _m.cos(a0 + f * step), r * R * _m.sin(a0 + f * step)))
    loops = [outline, _circle(0, 0, 0.23 * R, 40)]
    loops += [_circle(0.58 * R * _m.cos(a), 0.58 * R * _m.sin(a), 0.19 * R, 28)
              for a in [2 * _m.pi * i / 5 for i in range(5)]]
    body = profile_solid("sprocket", loops, 0.0048, mats["sprocket"], centre)
    bolts = [profile_solid("sprocket_bolt", [_circle(0.3 * R * _m.cos(a), 0.3 * R * _m.sin(a), 0.05 * R, 12)],
                           0.012, mats["button"], centre)
             for a in [2 * _m.pi * (i + 0.5) / 5 for i in range(5)]]
    return [body] + bolts


def delete_material_faces(obj, mat_name):
    idx = [i for i, m in enumerate(obj.data.materials) if m and m.name == mat_name]
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    doomed = [f for f in bm.faces if f.material_index in idx]
    bmesh.ops.delete(bm, geom=doomed, context="FACES")
    bm.to_mesh(obj.data)
    bm.free()
    return len(doomed)


def join_into(target, pieces):
    select_only([target] + pieces)
    bpy.context.view_layer.objects.active = target
    bpy.ops.object.join()


if kind == "bike":
    mats = {
        "rotor": hw_material("HW_Rotor", (0.52, 0.53, 0.55), 1.0, 0.3),
        "carrier": hw_material("HW_Carrier", (0.025, 0.025, 0.028), 0.7, 0.38),
        "button": hw_material("HW_Button", (0.7, 0.7, 0.72), 1.0, 0.25),
        "sprocket": hw_material("HW_Sprocket", (0.06, 0.06, 0.065), 0.9, 0.35),
    }
    fw, rw = parts["front_wheel"], parts["rear_wheel"]
    print("BRAKES front plate faces removed", delete_material_faces(fw, "Vt_Liu.009"))
    print("BRAKES rear plate faces removed", delete_material_faces(rw, "Vt_Liu.020"))
    fc = Vector((-0.636, -0.0474, 0.2318))
    pieces = []
    for side in (-1, 1):
        pieces += rotor(fc + Vector((0, side * 0.062, 0)), 0.1485, mats)
    join_into(fw, pieces)
    join_into(rw, sprocket(Vector((0.7339, -0.1713, 0.2531)), 0.104, mats))
    print("BRAKES rotors and sprocket added")


# ---------------------------------------------------------------------------
# LIGHTS, GLASS AND CHROME. The source model uses one white material for the
# windscreen, headlight lens and tail lens, one red one for both lamp
# interiors, and one amber one for all four blinkers. Split them by position
# into real materials: a smoked screen, clear lenses over glowing LEDs, amber
# blinker lenses (the site switches them on), mirror glass and a chrome
# exhaust. The web page and the product renders both read these from the GLB.

def lamp_material(name, rgb, rough=0.05, alpha=1.0, emit=None, strength=0.0, metal=0.0):
    mat = hw_material(name, rgb, metal, rough)
    b = mat.node_tree.nodes["Principled BSDF"]
    if alpha < 1:
        b.inputs["Alpha"].default_value = alpha
        mat.blend_method = "BLEND"
        mat.use_backface_culling = False
    if emit:
        b.inputs["Emission Color"].default_value = (*emit, 1)
        b.inputs["Emission Strength"].default_value = strength
    return mat


def split_material(rules):
    """rules: (source material, test(world centre) -> bool, new material)."""
    counts = {}
    for obj in [o for o in bpy.data.objects if o.type == "MESH"]:
        names = [s.material.name if s.material else None for s in obj.material_slots]
        mw = obj.matrix_world
        for poly in obj.data.polygons:
            src = names[poly.material_index] if names else None
            for src_name, test, new in rules:
                if src != src_name or not test(mw @ poly.center):
                    continue
                if new.name not in obj.data.materials:
                    obj.data.materials.append(new)
                poly.material_index = list(obj.data.materials).index(new)
                counts[new.name] = counts.get(new.name, 0) + 1
                break
    return counts


def set_principled(mat_name, rgb=None, metal=None, rough=None):
    mat = bpy.data.materials.get(mat_name)
    b = mat.node_tree.nodes["Principled BSDF"]
    if rgb: b.inputs["Base Color"].default_value = (*rgb, 1)
    if metal is not None: b.inputs["Metallic"].default_value = metal
    if rough is not None: b.inputs["Roughness"].default_value = rough


if kind == "bike":
    L = {
        "screen": lamp_material("UB_Windscreen", (0.03, 0.033, 0.038), rough=0.02, alpha=0.42),
        "head_lens": lamp_material("UB_HeadLens", (0.9, 0.92, 0.95), rough=0.02, alpha=0.12),
        # chrome reflector with a cool LED glow (keeps its shading, no white blob)
        "head_led": lamp_material("UB_HeadLED", (0.8, 0.82, 0.86), rough=0.14, metal=1.0, emit=(0.72, 0.84, 1.0), strength=1.4),
        # LED tail light: the red lens itself lights up
        "tail_lens": lamp_material("UB_TailLens", (0.5, 0.01, 0.012), rough=0.04, alpha=0.9, emit=(1.0, 0.02, 0.015), strength=3.0),
        "tail_led": lamp_material("UB_TailLED", (0.6, 0.015, 0.015), rough=0.3, emit=(1.0, 0.03, 0.02), strength=3.0),
        "blink_f": lamp_material("UB_BlinkerFront", (0.75, 0.33, 0.02), rough=0.08, emit=(1.0, 0.28, 0.0), strength=0.0),
        "blink_r": lamp_material("UB_BlinkerRear", (0.74, 0.32, 0.02), rough=0.08, emit=(1.0, 0.28, 0.0), strength=0.0),
        "plate": lamp_material("UB_PlateLight", (0.9, 0.9, 0.9), rough=0.2, emit=(1.0, 0.98, 0.95), strength=1.5),
        "mirror": lamp_material("UB_Mirror", (0.92, 0.93, 0.95), rough=0.02, metal=1.0),
    }
    front = lambda p: p.x < -0.6
    rear = lambda p: p.x > 0.6
    print("LIGHTS", split_material([
        # .015 white: screen (top of the nose), headlight lens (nose), tail lens
        ("Vt_Liu.015", lambda p: p.x < -0.3 and p.z > 0.8, L["screen"]),
        ("Vt_Liu.015", lambda p: p.x < -0.68 and p.z < 0.76, L["head_lens"]),
        ("Vt_Liu.015", lambda p: p.x > 0.7 and p.z > 0.78, L["tail_lens"]),
        # .019 red: lamp interiors front and rear
        ("Vt_Liu.019", lambda p: front(p) and p.z < 0.76, L["head_led"]),
        ("Vt_Liu.019", lambda p: rear(p) and p.z > 0.78, L["tail_led"]),
        # .008 amber: blinkers in the mirrors, on the plate holder, plate lamp
        ("Vt_Liu.008", lambda p: p.x < 0, L["blink_f"]),
        ("Vt_Liu.008", lambda p: 0.8 < p.x < 0.95, L["blink_r"]),
        ("Vt_Liu.008", lambda p: p.x >= 0.95, L["plate"]),
        ("Vt_Liu.021", lambda p: True, L["mirror"]),
    ]))
    # exhaust: polished silencer, titanium-tinted headers, satin heat shields
    set_principled("Vt_Liu", rgb=(0.9, 0.9, 0.92), metal=1.0, rough=0.07)
    set_principled("Vt_Liu.002", rgb=(0.78, 0.74, 0.68), metal=1.0, rough=0.12)
    set_principled("Vt_Liu.003", rgb=(0.03, 0.03, 0.032), metal=0.6, rough=0.35)
    # rims: deep gloss black instead of a flat mirror
    set_principled("Vt_Liu.004", rgb=(0.012, 0.012, 0.013), metal=0.4, rough=0.18)


def debrand_helmet():
    import numpy as np
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    from helmet_debrand import debrand
    jobs = {}  # image -> kind
    for m in bpy.data.materials:
        if not m.use_nodes:
            continue
        for n in m.node_tree.nodes:
            if n.type != "TEX_IMAGE" or not n.image:
                continue
            to = {l.to_socket.name for o in n.outputs for l in o.links}
            if m.name.startswith("big_helmet") and "Base Color" in to:
                jobs[n.image] = "shell"
            elif m.name.startswith("ineer_things") and "A" in to:
                jobs[n.image] = "liner"
    for img, k in jobs.items():
        w, h = img.size
        px = np.empty(w * h * 4, dtype=np.float32)
        img.pixels.foreach_get(px)
        rgba = px.reshape(h, w, 4)[::-1]  # Blender rows run bottom-up
        out, n = debrand(rgba.astype(np.float64), k)
        img.pixels.foreach_set(out[::-1].astype(np.float32).ravel())
        img.pack()  # export the edited pixels, not the original file bytes
        print(f"DEBRAND {img.name} ({k}): {n} px")


if kind == "helmet":
    debrand_helmet()
    # small Unbolted wordmark on the back of the shell, where the old logo was
    shell = bpy.data.objects["PART_shell"]
    c, size = bbox(shell)
    probe = BVHTree.FromObject(shell, bpy.context.evaluated_depsgraph_get())
    origin = shell.matrix_world.inverted() @ (c + Vector((0, size.y * 2, 0.03 * size.z)))
    loc, *_ = probe.ray_cast(origin, Vector((0, -1, 0)))
    if loc is None:
        raise SystemExit("helmet decal: no surface found")
    spot = shell.matrix_world @ loc
    mat = decal_material("UB_Wordmark", "wordmark.png")
    w = 0.42 * size.x
    print(f"helmet size {tuple(round(v, 3) for v in size)}")
    print(f"DECAL UB_Wordmark on shell: {add_decal(shell, mat, spot, (0, 1, 0.15), w, w / 4, lift=0.003 * size.x)} faces")

bpy.ops.export_scene.gltf(filepath=dst, export_format="GLB", export_apply=True,
                          export_yup=True, export_extras=False)
print("EXPORTED", dst)
