"""Draw the five demo references locally from geometric shapes."""

from functools import lru_cache
from io import BytesIO

from PIL import Image, ImageDraw

SCENES = (("scene", "桌面设备"), ("travel", "假日出行"), ("office", "办公桌"))
REFERENCES = {"hero", "error", *(name for name, _ in SCENES)}


def _background(d, name):
    if name == "scene":
        # A monitor, a phone and a wireless speaker.
        d.rectangle((0, 0, 1600, 1600), "#cde0ee")
        d.rounded_rectangle((60, -125, 1270, 606), 38, "#293646")
        d.rounded_rectangle((88, -96, 1242, 570), 20, "#567caa")
        d.polygon([(88, 410), (494, 116), (940, 570), (88, 570)], "#83b4c3")
        d.polygon([(350, 570), (935, 72), (1242, 292), (1242, 570)], "#98c9c4")
        d.ellipse((198, 82, 350, 234), "#ffeaaf")
        d.rectangle((390, 606, 620, 775), "#7f90a4")
        d.rectangle((0, 758, 1600, 1600), "#eef4f5")
        d.rounded_rectangle((1160, 378, 1478, 968), 50, "#34435b")
        d.rounded_rectangle((1174, 394, 1464, 950), 40, "#70b8cf")
        d.rounded_rectangle((1260, 416, 1378, 444), 14, "#34435b")
        d.rounded_rectangle((1234, 730, 1650, 1080), 84, "#8393ad")
        for y in range(849, 1020, 24):
            for x in range(1286, 1600, 24):
                d.ellipse((x, y, x + 9, y + 9), "#536482")
    elif name == "travel":
        # A window, mountain ridges and a carry-on suitcase.
        d.rectangle((0, 0, 1600, 1600), "#ffddae")
        d.ellipse((240, 78, 586, 424), "#ff976b")
        d.polygon([(0, 449), (590, 206), (944, 510), (1220, 210), (1600, 386),
                   (1600, 950), (0, 950)], "#adaebd")
        d.polygon([(0, 554), (317, 375), (660, 610), (895, 338), (1600, 484),
                   (1600, 950), (0, 950)], "#7088a1")
        d.rectangle((0, 820, 1600, 1600), "#f3cb9d")
        d.rounded_rectangle((1140, 90, 1400, 480), 42, outline="#4e5364", width=30)
        d.rounded_rectangle((976, 338, 1570, 1078), 70, "#c75d42")
        d.rounded_rectangle((976, 338, 1514, 1078), 70, "#ef8158")
        for x in range(1054, 1500, 90):
            d.rounded_rectangle((x, 414, x + 30, 993), 15, "#db6d4d")
        d.rounded_rectangle((1246, 524, 1468, 650), 18, "#fff1ce")
        d.line((1284, 573, 1430, 573), "#b98055", 10)
        d.line((1284, 606, 1378, 606), "#b98055", 10)
    elif name == "office":
        # Window mullions, books and a potted plant.
        d.rectangle((0, 0, 1600, 1600), "#dfece1")
        for x in range(100, 1600, 520):
            d.rectangle((x, 0, x + 32, 856), "#fdf9e9")
        d.rectangle((0, 272, 1600, 303), "#fdf9e9")
        d.rectangle((0, 818, 1600, 1600), "#ead2b9")
        for i, color in enumerate(("#94a6ae", "#c9896d", "#527b73")):
            y = 595 + i * 98
            d.rounded_rectangle((-80, y, 380 - i * 48, y + 98), 28, color)
            d.rounded_rectangle((-80, y + 12, 372 - i * 48, y + 86), 18, "#fff3dc")
        d.line((1320, 730, 1320, 210), "#527b62", 20)
        for y in (207, 398, 589):
            d.ellipse((1105, y - 120, 1322, y + 22), "#457c6a")
            d.ellipse((1314, y - 52, 1517, y + 88), "#6da37d")
        d.polygon([(1124, 650), (1514, 650), (1464, 960), (1174, 960)], "#c77853")
        d.rounded_rectangle((1098, 630, 1540, 722), 16, "#de9061")


def reference(name: str) -> Image.Image:
    """The rejected candidate has one USB-C slot. The selected one has three ports."""
    if name not in REFERENCES:
        raise ValueError("Unknown charger illustration")
    image = Image.new("RGB", (1600, 1600), "white")
    d = ImageDraw.Draw(image)
    _background(d, name)
    shadow = ImageDraw.Draw(image, "RGBA")
    for i in range(24):
        shadow.ellipse((230 + 11*i, 1080 + 3*i, 1380 - 11*i, 1260 - 3*i), (26, 33, 43, 4))

    # Parallel blades, top and side faces, then the inset front panel.
    for y in (524, 762):
        d.polygon([(202, y), (548, y + 88), (548, y + 178), (202, y + 90)], "#a9b1bb")
        d.polygon([(202, y), (244, y - 20), (590, y + 68), (548, y + 88)], "#d5dbe2")
        d.ellipse((248, y + 40, 280, y + 72), "#637085")
    d.rounded_rectangle((404, 328, 932, 958), 90, "#363f4f")
    d.polygon([(495, 328), (850, 328), (1192, 498), (831, 591), (423, 371)], "#526071")
    d.polygon([(404, 414), (870, 586), (867, 1153), (445, 941), (404, 870)], "#343c4a")
    d.line((442, 392, 775, 548), "#687383", 7)
    d.rounded_rectangle((738, 490, 1262, 1166), 99, "#151d28", "#617082", 7)
    d.rounded_rectangle((764, 514, 1236, 1140), 82, "#242c39", "#303948", 5)
    for y in ((827,) if name == "error" else (666, 818)):
        d.rounded_rectangle((895, y - 42, 1105, y + 42), 42, "#0c1017", "#858e9c", 5)
        d.rounded_rectangle((935, y - 8, 1065, y + 8), 8, "#8ccbc8")
    if name != "error":
        d.rounded_rectangle((866, 937, 1134, 1047), 9, "#0c1017", "#858e9c", 5)
        d.rectangle((884, 952, 1116, 993), "#82c9c8")
        for x in (920, 964, 1008, 1052):
            d.rectangle((x, 980, x + 17, 993), "#436874")
    return image


@lru_cache(maxsize=len(REFERENCES))
def thumbnail(name: str) -> bytes:
    with reference(name) as image, BytesIO() as buf:
        image.thumbnail((600, 600), Image.Resampling.LANCZOS)
        image.save(buf, "JPEG", quality=90)
        return buf.getvalue()
