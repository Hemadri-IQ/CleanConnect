"""Extensible waste category registry and dataset-label mapping for Clean Connect CV service.

Each canonical category matches Clean Connect's frontend registry (src/lib/waste-detection.ts).
BGR colors are used by OpenCV when rendering annotated images.
"""

from __future__ import annotations

CANONICAL_CATEGORIES: list[str] = [
    "plastic",
    "paper",
    "cardboard",
    "glass",
    "metal",
    "organic",
    "e_waste",
    "textile",
    "mixed",
    "other",
]

# OpenCV uses BGR ordering.
CATEGORY_COLORS_BGR: dict[str, tuple[int, int, int]] = {
    "plastic": (235, 99, 37),     # Blue   #2563eb
    "paper": (8, 179, 234),       # Yellow #eab308
    "cardboard": (22, 115, 249),  # Orange #f97316
    "glass": (212, 182, 6),       # Cyan   #06b6d4
    "metal": (234, 51, 147),      # Purple #9333ea
    "organic": (74, 163, 22),     # Green  #16a34a
    "e_waste": (38, 38, 220),     # Red    #dc2626
    "textile": (153, 72, 236),    # Pink   #ec4899
    "mixed": (128, 114, 107),     # Grey   #6b7280
    "other": (105, 85, 71),       # Slate  #475569
}

CATEGORY_DISPLAY_NAMES: dict[str, str] = {
    "plastic": "Plastic",
    "paper": "Paper",
    "cardboard": "Cardboard",
    "glass": "Glass",
    "metal": "Metal",
    "organic": "Organic",
    "e_waste": "E-waste",
    "textile": "Textile",
    "mixed": "Mixed",
    "other": "Other",
}

# Maps common TACO / TrashNet / Roboflow waste dataset class names into canonical categories.
DEFAULT_LABEL_MAPPING: dict[str, str] = {
    # Plastic
    "plastic": "plastic",
    "plastic bottle": "plastic",
    "clear plastic bottle": "plastic",
    "other plastic bottle": "plastic",
    "plastic bag": "plastic",
    "plastic bag & wrapper": "plastic",
    "plastic cup": "plastic",
    "plastic lid": "plastic",
    "plastic straw": "plastic",
    "plastic film": "plastic",
    "plastic utensils": "plastic",
    "plastic container": "plastic",
    "other plastic": "plastic",
    "wrapper": "plastic",
    "polythene": "plastic",
    "pet bottle": "plastic",
    "styrofoam": "plastic",
    "foam cup": "plastic",
    # Paper
    "paper": "paper",
    "paper cup": "paper",
    "disposable paper cup": "paper",
    "paper bag": "paper",
    "magazine paper": "paper",
    "normal paper": "paper",
    "newspaper": "paper",
    "tissues": "paper",
    "tissue": "paper",
    "napkin": "paper",
    "receipt": "paper",
    "wrapping paper": "paper",
    # Cardboard
    "cardboard": "cardboard",
    "corrugated carton": "cardboard",
    "egg carton": "cardboard",
    "drink carton": "cardboard",
    "other carton": "cardboard",
    "meal carton": "cardboard",
    "pizza box": "cardboard",
    "carton": "cardboard",
    "cardboard box": "cardboard",
    # Glass
    "glass": "glass",
    "glass bottle": "glass",
    "broken glass": "glass",
    "glass jar": "glass",
    "glass cup": "glass",
    # Metal
    "metal": "metal",
    "aluminium": "metal",
    "aluminum": "metal",
    "aluminium can": "metal",
    "aluminum can": "metal",
    "drink can": "metal",
    "food can": "metal",
    "aerosol": "metal",
    "metal lid": "metal",
    "pop tab": "metal",
    "scrap metal": "metal",
    "aluminium foil": "metal",
    "aluminum foil": "metal",
    "can": "metal",
    "tin": "metal",
    # Organic / Biodegradable
    "organic": "organic",
    "biodegradable": "organic",
    "food waste": "organic",
    "food": "organic",
    "organic waste": "organic",
    "fruit peel": "organic",
    "vegetable": "organic",
    "leaf": "organic",
    "leaves": "organic",
    "wood": "organic",
    # E-waste
    "e-waste": "e_waste",
    "ewaste": "e_waste",
    "e_waste": "e_waste",
    "battery": "e_waste",
    "electronic": "e_waste",
    "electronics": "e_waste",
    "cable": "e_waste",
    "wire": "e_waste",
    "charger": "e_waste",
    "circuit board": "e_waste",
    "phone": "e_waste",
    # Textile
    "textile": "textile",
    "cloth": "textile",
    "fabric": "textile",
    "clothes": "textile",
    "rag": "textile",
    "shoe": "textile",
    # Mixed
    "mixed": "mixed",
    "mixed waste": "mixed",
    "trash": "mixed",
    "garbage": "mixed",
    "litter": "mixed",
    "unlabeled litter": "mixed",
    # Other
    "other": "other",
    "unknown": "other",
    "cigarette": "other",
    "rope & strings": "other",
    "rubber": "other",
}


# Waste-relevant subset of the 80 COCO classes, used ONLY when a general COCO checkpoint
# (such as yolo11n.pt) is loaded so non-waste objects like "person", "chair", or "car" are ignored.
COCO_WASTE_RELEVANT_MAPPING: dict[str, str] = {
    "bottle": "plastic",
    "cup": "paper",
    "wine glass": "glass",
    "bowl": "plastic",
    "fork": "metal",
    "knife": "metal",
    "spoon": "metal",
    "banana": "organic",
    "apple": "organic",
    "sandwich": "organic",
    "orange": "organic",
    "broccoli": "organic",
    "carrot": "organic",
    "hot dog": "organic",
    "pizza": "organic",
    "donut": "organic",
    "cake": "organic",
    "book": "paper",
    "cell phone": "e_waste",
    "laptop": "e_waste",
    "mouse": "e_waste",
    "remote": "e_waste",
    "keyboard": "e_waste",
}


def is_coco_general_model(model_names: dict[int, str]) -> bool:
    """Detect whether the loaded checkpoint is a standard 80-class COCO detector."""
    lowered = {v.strip().lower() for v in model_names.values()}
    return len(model_names) == 80 and {"person", "car", "chair", "bottle"}.issubset(lowered)


def map_label_to_category(
    raw_label: str,
    custom_mapping: dict[str, str] | None = None,
    coco_general: bool = False,
) -> str | None:
    """Map a model class name to one of Clean Connect's canonical categories.

    Returns None when a general COCO class is not waste-relevant (e.g. 'person', 'chair').
    """
    cleaned = " ".join(raw_label.strip().lower().replace("_", " ").split())
    if custom_mapping and cleaned in custom_mapping:
        candidate = custom_mapping[cleaned]
        return candidate if candidate in CANONICAL_CATEGORIES else "other"
    if coco_general:
        return COCO_WASTE_RELEVANT_MAPPING.get(cleaned)
    if cleaned in DEFAULT_LABEL_MAPPING:
        return DEFAULT_LABEL_MAPPING[cleaned]
    for alias, cat in DEFAULT_LABEL_MAPPING.items():
        if alias in cleaned:
            return cat
    return "other"


def analyze_model_coverage(
    model_names: dict[int, str],
    custom_mapping: dict[str, str] | None = None,
    coco_general: bool = False,
) -> tuple[list[str], list[str]]:
    """Report honestly which canonical categories are covered vs missing by the loaded checkpoint."""
    supported = sorted(
        {
            cat
            for name in model_names.values()
            if (cat := map_label_to_category(name, custom_mapping, coco_general)) is not None
        }
    )
    missing = [cat for cat in CANONICAL_CATEGORIES if cat not in supported]
    return supported, missing
