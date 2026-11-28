"""
Renders the site's product images from our own part-grouped models, so every
image on the site comes from our own 3D assets (no third-party photos).

Every shot renders the whole assembled model and frames the camera on a set of
PART_<id> objects (a close-up of that area). Two looks:
  studio     bright, evenly lit product shot (transparent background; the page
             puts it on a light panel)
  cinematic  dark, low-key rim light (transparent background on a dark page)
A shot can also repaint the bodywork and the frame for the colour editions.

Usage:
  blender -b -P scripts/blender/render_cards.py -- <out_dir> [shot ...]
scripts/render-cards.sh renders everything and converts to WebP.
"""
import math
import os
import sys

import bpy
from mathutils import Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
BIKE = os.path.join(ROOT, "models-src", "parts", "h2.glb")
HELMET = os.path.join(ROOT, "models-src", "parts", "helmet.glb")

# Materials that carry the paint scheme (see the colour editions in
# src/config/editions.js; keep the two in sync).
BODY_MAT = "Vt_Liu.001"
FRAME_MAT = "Vt_Liu.006"
# name: (upper paint, frame, lower paint, pinstripe), linear RGB
EDITIONS = {
    "black": ((0.015, 0.015, 0.017), (0.0, 0.35, 0.01), (0.06, 0.062, 0.066), (0.02, 0.62, 0.18)),
    "red": ((0.42, 0.012, 0.018), (0.02, 0.02, 0.02), (0.012, 0.012, 0.014), (0.8, 0.8, 0.82)),
    "pearl": ((0.78, 0.79, 0.8), (0.0, 0.35, 0.01), (0.05, 0.052, 0.056), (0.02, 0.62, 0.18)),
    "blue": ((0.006, 0.018, 0.07), (0.55, 0.38, 0.08), (0.004, 0.005, 0.012), (0.65, 0.42, 0.08)),
}
# Livery split plane, v = a*x + b*z + d in Blender coordinates (z up).
# Same as LIVERY_PLANE in src/config/finish.js (there in three's y-up axes).
LIVERY = (-0.1, 1.0, -0.6)

# The source model marks tyres and black plastics as perfect mirrors
# (metallic 1, roughness 0), which turns them white under studio light.
# name: (metallic, roughness, coat). Mirrors src/config/materials.js.
MATERIAL_FIXES = {
    "Vt_Liu.001": (0.35, 0.3, 1.0),   # body paint: metallic flake under a clear coat
    "Vt_Liu.005": (0.0, 0.82, 0.0),    # tyres (the source marks them 95% metallic)
    "Vt_Liu.016": (0.0, 0.62, 0.0),    # rims, rubber and black hardware
    "Vt_Liu.011": (0.25, 0.4, 0.0),    # frame and engine black castings
    "Vt_Liu.004": (0.4, 0.18, 0.0),    # rims: gloss black
    "Vt_Liu.003": (0.3, 0.3, 0.0),
    "Vt_Liu.015": (1.0, 0.18, 0.0),    # silver trim
    "Vt_Liu.006": (0.6, 0.35, 0.6),    # frame paint
}

# Azimuth 0 = camera on the bike's left side; 180 = right side, front of the
# bike facing right (the classic spec-sheet profile).
# zoom < 1 pushes in tighter than "fit the framed parts".
SHOTS = {
    # feature cards
    "engine": dict(model=BIKE, frame=["engine"], az=15, el=2, size=(900, 1000), zoom=0.62),
    "frame": dict(model=BIKE, frame=["tank", "seat"], az=35, el=30, size=(900, 1000), zoom=0.8),
    "front": dict(model=BIKE, frame=["front_wheel", "front_fork"], az=-40, el=6, size=(900, 1000), zoom=0.95),
    "rear": dict(model=BIKE, frame=["rear_wheel", "swingarm"], az=150, el=8, size=(900, 1000), zoom=0.95),
    "fairing": dict(model=BIKE, frame=["front_fairing", "cockpit"], az=-70, el=6, size=(900, 1000), zoom=0.9),
    "helmet": dict(model=HELMET, az=-40, el=10, size=(900, 1000), zoom=1.1),
    # colour editions: right-side profile
    **{f"profile-{k}": dict(model=BIKE, az=180, el=4, size=(1800, 1000), zoom=0.56, paint=k) for k in EDITIONS},
    # dark, dramatic wide shot (showroom teaser) and the social preview
    "cinematic": dict(model=BIKE, az=-35, el=4, size=(2000, 1100), zoom=0.56, look="cinematic"),
    "og": dict(model=BIKE, az=-30, el=8, size=(1200, 630), zoom=0.62, look="cinematic"),
}


def reset(look):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = 128
    sc.cycles.use_denoising = True
    sc.render.film_transparent = True
    sc.view_settings.view_transform = "AgX"
    sc.view_settings.look = "AgX - Punchy"  # deep blacks: rubber and black paint stay dark
    sc.view_settings.exposure = -1.1 if look == "cinematic" else -0.6
    sc.render.image_settings.file_format = "PNG"
    sc.render.image_settings.color_mode = "RGBA"
    world = bpy.data.worlds.new("w")
    world.use_nodes = True
    bg = world.node_tree.nodes["Background"]
    if look == "cinematic":
        bg.inputs[0].default_value = (0.05, 0.05, 0.055, 1)
        bg.inputs[1].default_value = 0.6
    else:
        # Dark studio: paint and chrome mostly reflect black, so the shape is
        # drawn by the long highlights of the softboxes (classic studio photography).
        bg.inputs[0].default_value = (0.1, 0.1, 0.105, 1)
        bg.inputs[1].default_value = 0.5
    sc.world = world
    return sc


def area_light(name, loc, target, energy, size, color=(1, 1, 1)):
    light = bpy.data.lights.new(name, "AREA")
    light.energy = energy
    light.size = size
    light.color = color
    obj = bpy.data.objects.new(name, light)
    obj.location = loc
    obj.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.collection.objects.link(obj)


def set_color(mat_name, rgb, roughness=None):
    mat = bpy.data.materials.get(mat_name)
    if not mat or not mat.use_nodes:
        print("WARN material not found", mat_name)
        return
    for node in mat.node_tree.nodes:
        if node.type == "BSDF_PRINCIPLED":
            node.inputs["Base Color"].default_value = (*rgb, 1)
            if roughness is not None:
                node.inputs["Roughness"].default_value = roughness


def livery(mat_name, upper, lower, stripe):
    """Two-tone paint: upper fades into lower below the split, plus pinstripes."""
    mat = bpy.data.materials[mat_name]
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    N = nt.nodes.new
    geo = N("ShaderNodeNewGeometry")
    xyz = N("ShaderNodeSeparateXYZ")
    nt.links.new(geo.outputs["Position"], xyz.inputs[0])
    a, b, d = LIVERY

    def math(op, x, y=0.0):
        m = N("ShaderNodeMath"); m.operation = op
        for i, v in enumerate((x, y)):
            if isinstance(v, float): m.inputs[i].default_value = v
            else: nt.links.new(v, m.inputs[i])
        return m.outputs[0]

    v = math("ADD", math("ADD", math("MULTIPLY", xyz.outputs["X"], a), math("MULTIPLY", xyz.outputs["Z"], b)), d)

    def ramp(x, lo, hi, out_lo, out_hi):
        r = N("ShaderNodeMapRange"); r.interpolation_type = "SMOOTHSTEP"
        nt.links.new(x, r.inputs["Value"])
        r.inputs["From Min"].default_value, r.inputs["From Max"].default_value = lo, hi
        r.inputs["To Min"].default_value, r.inputs["To Max"].default_value = out_lo, out_hi
        return r.outputs["Result"]

    def mix(fac, c1, c2):
        m = N("ShaderNodeMix"); m.data_type = "RGBA"
        nt.links.new(fac, m.inputs["Factor"])
        for sock, c in ((m.inputs[6], c1), (m.inputs[7], c2)):
            if isinstance(c, tuple): sock.default_value = (*c, 1)
            else: nt.links.new(c, sock)
        return m.outputs[2]

    paint = mix(ramp(v, -0.14, -0.004, 0.0, 1.0), lower, upper)
    s1 = ramp(math("ABSOLUTE", v), 0.0018, 0.0026, 1.0, 0.0)
    s2 = ramp(math("ABSOLUTE", math("ADD", v, 0.012)), 0.0007, 0.0011, 0.85, 0.0)
    nt.links.new(mix(math("MAXIMUM", s1, s2), paint, stripe), bsdf.inputs["Base Color"])


def render(name, out_dir):
    shot = SHOTS[name]
    look = shot.get("look", "studio")
    w, h = shot["size"]
    sc = reset(look)
    bpy.ops.import_scene.gltf(filepath=shot["model"])

    for mat_name, (metal, rough, coat) in MATERIAL_FIXES.items():
        mat = bpy.data.materials.get(mat_name)
        for node in mat.node_tree.nodes if mat and mat.use_nodes else []:
            if node.type == "BSDF_PRINCIPLED":
                node.inputs["Metallic"].default_value = metal
                node.inputs["Roughness"].default_value = rough
                node.inputs["Coat Weight"].default_value = coat
                node.inputs["Coat Roughness"].default_value = 0.04
                if rough > 0.5:  # rubber: barely any specular sheen
                    node.inputs["Specular IOR Level"].default_value = 0.12
    if mat := bpy.data.materials.get("Vt_Liu.015"):
        set_color("Vt_Liu.015", (0.62, 0.63, 0.65))
    if bpy.data.materials.get("Vt_Liu.005"):
        # tyre rubber: darker than the web value (0.018) because the studio
        # softboxes are far brighter than three.js' RoomEnvironment
        set_color("Vt_Liu.005", (0.004, 0.004, 0.0045))
        for node in bpy.data.materials["Vt_Liu.005"].node_tree.nodes:
            if node.type == "BSDF_PRINCIPLED":  # the softboxes would grey it out
                node.inputs["Specular IOR Level"].default_value = 0.04

    # every bike shot is painted: an edition if named, otherwise Carbon Black
    if shot["model"] == BIKE:
        body, frame, lower, stripe = EDITIONS[shot.get("paint", "black")]
        livery(BODY_MAT, body, lower, stripe)
        set_color(FRAME_MAT, frame)

    keep = shot.get("frame")
    objs = [o for o in sc.objects if o.type == "MESH"]
    framed = [o for o in objs if keep is None or o.name.split(".")[0].removeprefix("PART_") in keep]
    pts = [o.matrix_world @ Vector(c) for o in framed for c in o.bound_box]
    mn = Vector([min(p[i] for p in pts) for i in range(3)])
    mx = Vector([max(p[i] for p in pts) for i in range(3)])
    ctr = (mn + mx) / 2
    radius = (mx - mn).length / 2

    sc.render.resolution_x, sc.render.resolution_y = w, h
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    sc.collection.objects.link(cam)
    sc.camera = cam
    cam.data.lens = 70
    a, e = math.radians(shot["az"]), math.radians(shot["el"])
    direction = Vector((math.sin(a), -math.cos(a), math.sin(e))).normalized()
    # distance so the bounding sphere fits the narrower side of the frame
    fov = cam.data.angle if w <= h else 2 * math.atan(math.tan(cam.data.angle / 2) * h / w)
    dist = radius / math.sin(fov / 2) * shot["zoom"]
    cam.location = ctr + direction * dist
    cam.rotation_euler = (ctr - cam.location).to_track_quat("-Z", "Y").to_euler()
    cam.data.clip_end = dist * 4

    s = radius * 3
    # lights are placed relative to the camera so every angle is lit the same way
    right = direction.cross(Vector((0, 0, 1))).normalized()
    up = Vector((0, 0, 1))
    if look == "cinematic":
        area_light("key", ctr + (direction * 0.6 - right * 1.2 + up * 1.4) * s, ctr, 900 * s * s, s * 0.9)
        area_light("rim", ctr + (-direction * 1.4 + right * 1.2 + up * 0.8) * s, ctr, 1100 * s * s, s * 0.5, (0.6, 0.8, 1.0))
        area_light("kick", ctr + (direction * 1.5 + right * 0.2 - up * 0.3) * s, ctr, 160 * s * s, s, (0.75, 1.0, 0.85))
    else:
        # big overhead softbox, two side strips for long highlights, soft front fill
        area_light("top", ctr + up * 1.6 * s, ctr, 260 * s * s, s * 1.6)
        area_light("stripL", ctr + (direction * 0.9 - right * 1.3 + up * 0.5) * s, ctr, 160 * s * s, s * 0.5)
        area_light("stripR", ctr + (direction * 0.9 + right * 1.3 + up * 0.5) * s, ctr, 160 * s * s, s * 0.5)
        area_light("fill", ctr + (direction * 1.6 - up * 0.1) * s, ctr, 40 * s * s, s * 1.2)
        area_light("rim", ctr + (-direction * 1.4 + up * 0.8) * s, ctr, 260 * s * s, s * 0.8)

    sc.render.filepath = os.path.join(out_dir, f"{name}.png")
    bpy.ops.render.render(write_still=True)
    print("RENDERED", sc.render.filepath)


args = sys.argv[sys.argv.index("--") + 1:]
out_dir = os.path.abspath(args[0])
os.makedirs(out_dir, exist_ok=True)
for shot in args[1:] or SHOTS.keys():
    render(shot, out_dir)
