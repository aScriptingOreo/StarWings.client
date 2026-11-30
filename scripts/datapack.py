"""Build the game data pack the TOOLS tab reads, from the game's Data.p4k.

Needs a built StarBreaker CLI. Run after each game patch:

    python -I scripts/datapack.py <starbreaker.exe> <Data.p4k> [out_dir]

Writes <out_dir>/<build>/{mining,crafting,missions,manifest}.json (default out_dir: datapack/). Every name is
stored as its localization key plus the English text, so the app can show StarStrings text
when it has it. It prints the wrangler commands that upload it to R2 (bucket starwing-data);
run them from StarWing/server. The manifest goes last, so clients never see a half-uploaded build.
"""
import hashlib
import json
import re
import subprocess
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from locations import localization, records  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
# Index of the mining signature in SSCSignatureSystemBaseSignatureParams.signatures.
MINING_SIGNATURE = 4
# Mining fields with no StarMapObject of their own.
FIELDS = {
    "aaronhalo": "Aaron Halo",
    "stanton2c_belt": "Yela asteroid belt",
    "nyx_glaciemring": "Glaciem Ring",
    "nyx_keegerbelt": "Keeger Belt",
    "pyro_deepspaceasteroids": "Pyro deep space asteroids",
    "lagrange_occupied": "Lagrange points (occupied)",
}


def field_name(code: str) -> str:
    """`lagrange_a` -> `Lagrange point A`, `pyro_cool01` -> `Pyro Cool 01`."""
    if code in FIELDS:
        return FIELDS[code]
    if code.startswith("lagrange_"):
        return "Lagrange points " + code.removeprefix("lagrange_").upper()
    return " ".join(part.capitalize() for part in code.replace("0", " 0", 1).split("_"))


def stem(reference: str | None) -> str:
    """`file://…/rockcompositionpresets/asteroid_itype_ice.json` -> `asteroid_itype_ice`."""
    return Path(reference or "").stem.lower()


def short(record: dict) -> str:
    """`MineableComposition.Asteroid_IType_Ice` -> `asteroid_itype_ice`."""
    return record["_RecordName_"].split(".", 1)[1].lower()


class Pack:
    def __init__(self, starbreaker: str, p4k: str, work: Path):
        self.starbreaker, self.work = starbreaker, work
        subprocess.run([starbreaker, "p4k", "extract", "--p4k", p4k, "-o", str(work),
                        "--filter", "Data/Game2.dcb"], check=True, capture_output=True)
        subprocess.run([starbreaker, "p4k", "extract", "--p4k", p4k, "-o", str(work),
                        "--filter", "**/Localization/english/global.ini"],
                       check=True, capture_output=True)
        self.dcb = work / "Data" / "Game2.dcb"
        self.names = localization(work / "Data" / "Localization" / "english" / "global.ini")

    def query(self, kind: str, glob: str | None = None) -> list[dict]:
        out = self.work / f"{kind}.json"
        command = [self.starbreaker, "dcb", "query", "--dcb", str(self.dcb), kind]
        if glob:
            command += ["--filter", glob]
        with out.open("w", encoding="utf-8") as file:
            subprocess.run(command, stdout=file, stderr=subprocess.DEVNULL, check=True)
        return list(records(out))

    def values(self, path: str) -> dict[str, str]:
        """A property path for every record: short record name -> value (`record<TAB>value` lines).
        Also remembers each record's exact name (`self.exact`), which `named` needs."""
        command = [self.starbreaker, "dcb", "query", "--dcb", str(self.dcb), path]
        lines = subprocess.run(command, capture_output=True, check=True, encoding="utf-8").stdout
        pairs = [line.split("\t", 1) for line in lines.splitlines() if "\t" in line]
        self.exact = getattr(self, "exact", {}) | {record.split(".", 1)[1].lower(): record.split(".", 1)[1] for record, _ in pairs}
        return {record.split(".", 1)[1].lower(): value for record, value in pairs}

    def named(self, kind: str, names: set[str]) -> dict[str, dict]:
        """Whole records by lowercase short name. The filter is case-sensitive and a command line
        holds ~32k characters, so exact names go in batches."""
        exact = sorted(self.exact[name] for name in names if name in self.exact)
        out = {}
        for start in range(0, len(exact), 400):
            glob = "*.{" + ",".join(exact[start:start + 400]) + "}"
            out |= {short(record): record for record in self.query(kind, glob)}
        return out

    def text(self, key: str | None) -> dict | None:
        """`@key` -> {key, name}; None when the game has no text for it."""
        key = (key or "").lstrip("@")
        name = self.names.get(key.split(",")[0].lower(), "").strip()
        if not key or not name or name.startswith("@") or "PLACEHOLDER" in name.upper():
            return None
        return {"key": key, "name": name.replace("\\n", "\n").strip()}


def walk(node, kind: str):
    """Every dict of `_Type_` kind anywhere inside node."""
    if isinstance(node, dict):
        if node.get("_Type_") == kind:
            yield node
        for value in node.values():
            yield from walk(value, kind)
    elif isinstance(node, list):
        for value in node:
            yield from walk(value, kind)


def component(record: dict, kind: str) -> dict | None:
    return next((c for c in record["_RecordValue_"].get("Components") or []
                 if c and c.get("_Type_") == kind), None)


def resources(pack: Pack) -> dict[str, dict]:
    """ResourceType record name -> {name, density, refined}."""
    out = {}
    for database in pack.query("ResourceTypeDatabase"):
        for resource in walk(database, "ResourceType"):
            density = next(walk(resource.get("densityType"), "GramsPerCubicCentimeter"), {})
            refined = resource.get("refinedVersion")
            out[resource["_RecordName_"]] = {
                "text": pack.text(resource.get("displayName")),
                "density": density.get("gramsPerCubicCentimeter"),
                "refined": refined.get("_RecordName_") if isinstance(refined, dict) else None,
            }
    return out


def mining(pack: Pack, places: dict[str, dict]) -> dict:
    types = resources(pack)

    elements = {}
    for record in pack.query("MineableElement"):
        value = record["_RecordValue_"]
        resource = types.get((value.get("resourceType") or {}).get("_RecordName_"), {})
        refined = types.get(resource.get("refined"), {})
        elements[short(record)] = {
            "id": short(record),
            # A few have no game name (MinableElement_FPS_VlkLimpet): the record name's last part.
            "text": resource.get("text") or {"key": "", "name": short(record).split("_")[-1].capitalize()},
            "refined": refined.get("text"),
            "density": resource.get("density"),
            "instability": value.get("elementInstability"),
            "resistance": value.get("elementResistance"),
            "window": value.get("elementOptimalWindowMidpoint"),
            "windowRandomness": value.get("elementOptimalWindowMidpointRandomness"),
            "windowThinness": value.get("elementOptimalWindowThinness"),
            "explosion": value.get("elementExplosionMultiplier"),
            "cluster": value.get("elementClusterFactor"),
        }

    compositions = {}
    for record in pack.query("MineableComposition"):
        value = record["_RecordValue_"]
        parts = [{
            "element": stem(part.get("mineableElement")),
            "min": part.get("minPercentage"),
            "max": part.get("maxPercentage"),
            "probability": part.get("probability"),
        } for part in value.get("compositionArray") or []]
        parts = [part for part in parts if part["element"] in elements]
        text = pack.text(value.get("depositName"))
        if parts and text and not re.search(r"test|template", short(record)):
            compositions[short(record)] = {"text": text, "minElements": value.get("minimumDistinctElements"),
                                           "parts": parts}

    # Rock entities: which composition, how big a mining signature, ship/hand/ROC.
    rocks = {}
    for record in pack.query("EntityClassDefinition", "*Mineable*"):
        params = component(record, "MineableParams")
        composition = stem((params or {}).get("composition"))
        if composition not in compositions:
            continue
        signatures = next(walk(component(record, "SSCSignatureSystemParams"),
                               "SSCSignatureSystemBaseSignatureParams"), {}).get("signatures") or []
        mode = stem(params.get("globalParams"))
        rocks[short(record)] = {
            "composition": composition,
            "signature": signatures[MINING_SIGNATURE] if len(signatures) > MINING_SIGNATURE else None,
            "mode": "fps" if "fps" in mode else "vehicle" if "vehicle" in mode or "roc" in mode else "ship",
        }

    harvestables = {short(record): stem(record["_RecordValue_"].get("entityClass"))
                    for record in pack.query("HarvestablePreset")}

    locations = []
    for record in pack.query("HarvestableProviderPreset", "*HPP_*"):
        code = short(record).removeprefix("hpp_")
        groups = []
        for group in record["_RecordValue_"].get("harvestableGroups") or []:
            entries = [(rocks.get(harvestables.get(stem(entry.get("harvestable")), "")),
                        entry.get("relativeProbability") or 0) for entry in group.get("harvestables") or []]
            entries = [(rock, weight) for rock, weight in entries if rock and weight > 0]
            total = sum(weight for _, weight in entries)
            if not entries:
                continue
            groups.append({
                "name": group.get("groupName"),
                "probability": group.get("groupProbability"),
                "deposits": [{"composition": rock["composition"], "share": round(weight / total, 4)}
                             for rock, weight in sorted(entries, key=lambda pair: -pair[1])],
            })
        if groups:
            place = places.get(code.replace("_", ""), places.get(code))
            place = place or {"key": "", "name": field_name(code)}
            locations.append({"id": code, "text": place, "groups": groups})

    refining = [{
        "id": short(record),
        "text": pack.text(record["_RecordValue_"].get("processName")),
        "detail": pack.text(record["_RecordValue_"].get("processDetail")),
        "speed": record["_RecordValue_"].get("refiningSpeed"),
        "quality": record["_RecordValue_"].get("refiningQuality"),
    } for record in pack.query("RefiningProcess")]

    # One entry per deposit kind, with every signature it comes in.
    deposits = []
    for composition_id, composition in sorted(compositions.items()):
        kinds = [rock for rock in rocks.values() if rock["composition"] == composition_id]
        if not kinds:
            continue
        deposits.append({
            "id": composition_id,
            **composition,
            "modes": sorted({rock["mode"] for rock in kinds}),
            "signatures": sorted({rock["signature"] for rock in kinds if rock["signature"]}),
        })
    used = {part["element"] for deposit in deposits for part in deposit["parts"]}
    return {
        "elements": [element for key, element in sorted(elements.items()) if key in used],
        "deposits": deposits,
        "locations": sorted(locations, key=lambda location: location["id"]),
        "refining": sorted(refining, key=lambda process: process["id"]),
    }


def crafting(pack: Pack) -> dict:
    """Blueprints as recipe trees the TOOLS crafting page computes on directly.

    A node is a slot: {text, count, multiplier?, modifiers, options}. `count` of its options are
    used (nearly always all of them). Leaves are {kind: resource|item, text, quantity, minQuality}
    (resource quantity in SCU). A modifier is {property, ranges: [[from, to, kind, start, end]]}:
    for a slot quality q in from..to (0-1000) the property changes by start + (end - start) *
    (q - from) / (to - from), as a multiplier (kind "mul") or a whole-number step ("add").
    These are the game's own CraftingGameplayPropertyModifierValueRange_* records, unchanged.
    """
    types = resources(pack)
    entity_names = pack.values("EntityClassDefinition.Components[SAttachableComponentParams].AttachDef.Localization.Name")

    def item(entity: str) -> dict:
        code = stem(entity)
        return pack.text(entity_names.get(code)) or {"key": "", "name": code.replace("_", " ")}

    properties = {}
    for record in pack.query("CraftingGameplayPropertyDef"):
        value = record["_RecordValue_"]
        unit, scale = UNITS.get(short(record), ("", 1))
        properties[short(record)] = {
            "text": pack.text(value.get("propertyName")) or {"key": "", "name": short(record).removeprefix("gpp_")},
            "unit": unit,
            "scale": scale,
        }

    def modifiers(node: dict) -> list:
        out = []
        for context in node.get("context") or []:
            for modifier in ((context or {}).get("gameplayPropertyModifiers") or {}).get("gameplayPropertyModifiers") or []:
                if not modifier:
                    continue
                ranges = []
                for item_range in modifier.get("valueRanges") or []:
                    if not item_range:
                        continue
                    add = "Additive" in item_range["_Type_"]
                    prefix = "additiveModifier" if add else "modifier"
                    ranges.append([item_range["startQuality"], item_range["endQuality"], "add" if add else "mul",
                                   item_range[prefix + "AtStart"], item_range[prefix + "AtEnd"]])
                property_id = stem(modifier.get("gameplayPropertyRecord"))
                if ranges and property_id in properties:
                    out.append({"property": property_id, "ranges": ranges})
        return out

    def cost(node: dict | None) -> dict | None:
        if not node:
            return None
        kind = node["_Type_"]
        # Quantity multiplier (a few armor pieces, on materials): kept as is, `craft()` applies it.
        multiplier = next((context["multiplier"] for context in node.get("context") or []
                           if context and context["_Type_"] == "CraftingCostContext_QuantityMultiplier"), None)
        extra = {"multiplier": multiplier} if multiplier else {}
        if kind == "CraftingCost_Resource":
            resource = types.get((node.get("resource") or {}).get("_RecordName_"), {})
            return {"kind": "resource", "text": resource.get("text") or {"key": "", "name": "?"},
                    "quantity": (node.get("quantity") or {}).get("standardCargoUnits", 0),
                    "minQuality": node.get("minQuality", 0), **extra}
        if kind == "CraftingCost_Item":
            return {"kind": "item", "text": item(node.get("entityClass")),
                    "quantity": node.get("quantity", 1), "minQuality": node.get("minQuality", 0), **extra}
        options = [option for option in map(cost, node.get("options") or []) if option]
        slot = {"text": pack.text((node.get("nameInfo") or {}).get("displayName"))
                or {"key": "", "name": ((node.get("nameInfo") or {}).get("debugName") or "").strip(": ").title()},
                "count": node.get("count", len(options)), "modifiers": modifiers(node), "options": options}
        if multiplier:
            slot["multiplier"] = multiplier
        return slot

    blueprints = []
    for record in pack.query("CraftingBlueprintRecord"):
        blueprint = record["_RecordValue_"]["blueprint"]
        process = blueprint.get("processSpecificData") or {}
        tiers = blueprint.get("tiers") or []
        if process.get("_Type_") != "CraftingProcess_Creation" or not tiers:
            continue
        # ponytail: first tier only; every 4.10 blueprint has exactly one. Add a tier picker if that changes.
        costs = tiers[0]["recipe"]["costs"]
        time = costs.get("craftTime") or {}
        category = ((blueprint.get("category") or {}).get("_RecordName_") or ".Other").split(".", 1)[1]
        blueprints.append({
            "entity": stem(process.get("entityClass")),
            "id": short(record),
            # A few point at no item (BP_CRAFT_COOL_S04_CNOU_Pioneer): named after the blueprint.
            "text": item(process.get("entityClass")) if stem(process.get("entityClass"))
            else {"key": "", "name": short(record).removeprefix("bp_craft_").replace("_", " ")},
            "category": re.sub(r"(?<=[a-z])(?=[A-Z0-9])|(?<=[A-Z])(?=[A-Z][a-z])", " ", category),
            "seconds": time.get("days", 0) * 86400 + time.get("hours", 0) * 3600
            + time.get("minutes", 0) * 60 + time.get("seconds", 0),
            "cost": cost(costs.get("mandatoryCost")),
        })
    # Base stats: the crafted items, the magazines FPS weapons load, their ammo, armor resistances.
    items = pack.named("EntityClassDefinition", {blueprint["entity"] for blueprint in blueprints})
    magazines = pack.named("EntityClassDefinition", {stem(Base(item, {}, {}, {}).get("SCItemWeaponComponentParams", "ammoContainerRecord"))
                                                      for item in items.values()} - {""})
    ammo = {short(record): record for record in pack.query("AmmoParams")}
    resistances = {short(record): record for record in pack.query("DamageResistanceMacro")}
    for blueprint in blueprints:
        item = items.get(blueprint.pop("entity"))
        reader = item and Base(item, magazines, ammo, resistances)
        base = {}
        for property_id in {modifier["property"] for modifier in walk_modifiers(blueprint["cost"])}:
            value = reader and BASE.get(property_id) and BASE[property_id](reader)
            if isinstance(value, (int, float)) and not isinstance(value, bool):
                base[property_id] = value
        blueprint["base"] = base
        if reader and reader.unit:
            blueprint["units"] = {"gpp_weapon_damage": reader.unit}
    used = {modifier["property"] for blueprint in blueprints for modifier in walk_modifiers(blueprint["cost"])}
    return {
        "properties": {key: value for key, value in properties.items() if key in used},
        "blueprints": sorted(blueprints, key=lambda blueprint: blueprint["text"]["name"]),
    }


def first(node, key: str):
    """The first `key` holding a number anywhere inside node, depth first (the item's primary fire mode)."""
    if isinstance(node, dict):
        if isinstance(node.get(key), (int, float)) and not isinstance(node.get(key), bool):
            return node[key]
        node = list(node.values())
    if isinstance(node, list):
        for value in node:
            found = first(value, key)
            if found is not None:
                return found
    return None


DAMAGE_TYPES = ("DamagePhysical", "DamageEnergy", "DamageDistortion", "DamageThermal", "DamageBiochemical", "DamageStun")

# Where each crafting property's base value lives on the crafted item: the game links them in code,
# not data, so this table is the one hand-kept part. After a patch, a property the game adds shows
# as a % change only until it gets a line here. `x` is the Base helper below; None = no single base
# value (recoil is a set of curve multipliers; the game itself shows only the % change).
BASE = {
    "gpp_health_maxhealth": lambda x: x.get("SHealthComponentParams", "Health"),
    "gpp_shield_maxhealth": lambda x: x.get("SCItemShieldGeneratorParams", "MaxShieldHealth"),
    "gpp_itemresource_powergeneration": lambda x: x.delta("ItemResourceDeltaGeneration", "units"),
    "gpp_itemresource_coolantgeneration": lambda x: x.delta("ItemResourceDeltaConversion", "standardResourceUnits"),
    "gpp_quantum_speed": lambda x: x.get("SCItemQuantumDriveParams", "params", "driveSpeed"),
    "gpp_quantum_fuelrequirement": lambda x: x.get("SCItemQuantumDriveParams", "quantumFuelRequirement"),
    "gpp_radar_minaimassistdistance": lambda x: x.get("SCItemRadarComponentParams", "aimAssist", "distanceMinAssignment"),
    "gpp_radar_maxaimassistdistance": lambda x: x.get("SCItemRadarComponentParams", "aimAssist", "distanceMaxAssignment"),
    "gpp_weapon_firerate": lambda x: first(x.get("SCItemWeaponComponentParams", "fireActions"), "fireRate"),
    "gpp_weapon_damage": lambda x: x.damage(),
    "gpp_weapon_tractor_force": lambda x: x.tractor("maxForce"),
    "gpp_weapon_tractor_maxdist": lambda x: x.tractor("maxDistance"),
    "gpp_weapon_tractor_fullstrengthdist": lambda x: x.tractor("fullStrengthDistance"),
    "gpp_weapon_tractor_maxvolume": lambda x: x.tractor("maxVolume"),
    "gpp_weapon_hullscraping_speed": lambda x: x.salvage("salvageSpeedMultiplier"),
    "gpp_weapon_hullscraping_radius": lambda x: x.salvage("radiusMultiplier"),
    "gpp_weapon_hullscraping_efficiency": lambda x: x.salvage("extractionEfficiency"),
    "gpp_armor_temperaturemin": lambda x: x.get("SCItemClothingParams", "TemperatureResistance", "MinResistance"),
    "gpp_armor_temperaturemax": lambda x: x.get("SCItemClothingParams", "TemperatureResistance", "MaxResistance"),
    "gpp_armor_radiationdissipation": lambda x: x.get("SCItemClothingParams", "RadiationResistance", "RadiationDissipationRate"),
    "gpp_armor_radiationcapacity": lambda x: x.get("SCItemClothingParams", "RadiationResistance", "MaximumRadiationCapacity"),
    "gpp_armor_damagemitigation": lambda x: x.mitigation(),
    "gpp_weapon_recoil_kick": None,
    "gpp_weapon_recoil_handling": None,
    "gpp_weapon_recoil_smoothness": None,
}


# How base values show: (unit, scale). Units the game's own format strings use where it has one.
UNITS = {
    "gpp_health_maxhealth": ("HP", 1), "gpp_shield_maxhealth": ("HP", 1), "gpp_itemresource_powergeneration": ("pips", 1),
    "gpp_quantum_speed": ("Mm/s", 1e-6), "gpp_radar_minaimassistdistance": ("m", 1), "gpp_radar_maxaimassistdistance": ("m", 1),
    "gpp_weapon_firerate": ("RPM", 1), "gpp_weapon_damage": ("per shot", 1), "gpp_weapon_tractor_force": ("N", 1),
    "gpp_weapon_tractor_maxdist": ("m", 1), "gpp_weapon_tractor_fullstrengthdist": ("m", 1), "gpp_weapon_hullscraping_speed": ("×", 1),
    "gpp_weapon_hullscraping_radius": ("×", 1), "gpp_weapon_hullscraping_efficiency": ("%", 100), "gpp_armor_temperaturemin": ("°C", 1),
    "gpp_armor_temperaturemax": ("°C", 1), "gpp_armor_radiationdissipation": ("mRem/s", 1), "gpp_armor_radiationcapacity": ("mRem", 1),
    "gpp_armor_damagemitigation": ("%", 100),
}


class Base:
    """Reads base values off one crafted item record, following links to its magazine, ammo and armor records."""

    def __init__(self, record: dict, magazines: dict, ammo: dict, resistances: dict):
        self.components = {c["_Type_"]: c for c in record["_RecordValue_"].get("Components") or [] if c}
        self.magazines, self.ammo, self.resistances = magazines, ammo, resistances
        self.unit = None  # set when a value's unit differs from the property's usual one

    def get(self, component: str, *path):
        node = self.components.get(component)
        for key in path:
            node = node.get(key) if isinstance(node, dict) else None
        return node

    def delta(self, kind: str, unit: str):
        for state in self.get("ItemResourceComponentParams", "states") or []:
            for delta in (state or {}).get("deltas") or []:
                if delta and delta["_Type_"] == kind:
                    return ((delta.get("generation") or {}).get("resourceAmountPerSecond") or {}).get(unit)
        return None

    def tractor(self, key: str):
        actions = self.get("SCItemWeaponComponentParams", "fireActions") or []
        return next((a.get(key) for a in actions if a and a["_Type_"] == "SWeaponActionFireTractorBeamParams"), None)

    def salvage(self, key: str):
        for modifier in self.get("EntityComponentAttachableModifierParams", "modifiers") or []:
            value = (((modifier or {}).get("weaponModifier") or {}).get("weaponStats") or {}).get("salvageModifier")
            if value:
                return value.get(key)
        return None

    def damage(self):
        """Damage per shot, all damage types: the projectile's hit plus its explosion, from the weapon's own ammo or its magazine's (FPS). Beams (mining lasers): per second,
        noted in `self.unit`."""
        total = lambda info: sum(info.get(kind) or 0 for kind in DAMAGE_TYPES) if isinstance(info, dict) else 0
        record = self.get("SAmmoContainerComponentParams", "ammoParamsRecord")
        magazine = self.magazines.get(stem(self.get("SCItemWeaponComponentParams", "ammoContainerRecord")))
        if not record and magazine:
            record = Base(magazine, {}, {}, {}).get("SAmmoContainerComponentParams", "ammoParamsRecord")
        ammo = self.ammo.get(stem(record)) or self.ammo.get(stem(record).removeprefix("ammoparams."))
        projectile = ((ammo or {}).get("_RecordValue_") or {}).get("projectileParams") or {}
        explosion = ((projectile.get("detonationParams") or {}).get("explosionParams") or {}).get("damage")
        # Hit plus explosion: distortion guns do all theirs in the blast (the hit is a token 0.0001).
        value = total(projectile.get("damage")) + total(explosion[0] if isinstance(explosion, list) and explosion else explosion)
        if not value:
            beam = next((a for a in self.get("SCItemWeaponComponentParams", "fireActions") or []
                         if a and a["_Type_"] == "SWeaponActionFireBeamParams"), None)
            value = total((beam or {}).get("damagePerSecond"))
            self.unit = "per s" if value else None
        return round(value, 3) or None

    def mitigation(self):
        """Share of physical damage the armor stops: 1 - its resistance record's multiplier."""
        record = self.resistances.get(stem(self.get("SCItemSuitArmorParams", "damageResistance")))
        multiplier = ((((record or {}).get("_RecordValue_") or {}).get("damageResistance") or {}).get("PhysicalResistance") or {}).get("Multiplier")
        return None if multiplier is None else round(1 - multiplier, 4)


def walk_modifiers(node: dict | None):
    if node and "modifiers" in node:
        yield from node["modifiers"]
        for option in node["options"]:
            yield from walk_modifiers(option)


SYSTEMS_IN_NAMES = {"stanton", "pyro", "nyx"}
DIFFICULTIES = {"veryeasy": "Very easy", "easy": "Easy", "medium": "Medium", "hard": "Hard", "veryhard": "Very hard", "super": "Super"}


def missions(pack: Pack, blueprint_names: dict) -> dict:
    """Contracts as cards: title, drops (blueprint pools, items), aUEC and reputation on success.

    Most contracts pay a `ContractResult_CalculatedReward`: the servers work the aUEC out, so the
    files have no number (`aUEC: null`, `calculated: true`). Only a handful carry a fixed
    `ContractResult_Reward`. Untitled SubContracts are stages of their parent; their drops count there.
    Blueprint pools are stored once (`pools`: id -> [[blueprint id, share of draws]]), named in
    `blueprints` (ids are crafting.json's, so a drop can open its recipe).
    """
    entity_names = pack.values("EntityClassDefinition.Components[SAttachableComponentParams].AttachDef.Localization.Name")
    item = lambda entity: pack.text(entity_names.get(stem(entity))) or {"key": "", "name": stem(entity).replace("_", " ")}
    rep_amounts = {short(r): r["_RecordValue_"].get("reputationAmount") for r in pack.query("SReputationRewardAmount")}
    factions = {short(r): pack.text(r["_RecordValue_"].get("displayName")) for r in pack.query("FactionReputation")}
    pools = {}
    for record in pack.query("BlueprintPoolRecord"):
        rewards = [(stem(x.get("blueprintRecord")), x.get("weight") or 1) for x in record["_RecordValue_"].get("blueprintRewards") or [] if x]
        total = sum(weight for _, weight in rewards) or 1
        pools[short(record)] = [[blueprint, round(weight / total, 4)] for blueprint, weight in rewards if blueprint]

    def results(node):
        """Every result in a contract and its stages, on success (missionResults[0])."""
        if isinstance(node, dict):
            if node.get("_Type_", "").startswith("ContractResult_") or node.get("_Type_") == "BlueprintRewards":
                outcomes = node.get("missionResults")
                if not outcomes or outcomes[0] is True:
                    yield node
            for value in node.values():
                yield from results(value)
        elif isinstance(node, list):
            for value in node:
                yield from results(value)

    def contracts(node):
        if isinstance(node, dict):
            if node.get("_Type_") in ("CareerContract", "Contract"):
                yield node
            for value in node.values():
                yield from contracts(value)
        elif isinstance(node, list):
            for value in node:
                yield from contracts(value)

    cards = []
    for generator in pack.query("ContractGenerator"):
        giver = re.sub(r"(?<=[a-z])(?=[A-Z])", " ", generator["_RecordName_"].split(".", 1)[1].split("_")[0])
        for contract in contracts(generator["_RecordValue_"]):
            if contract.get("notForRelease") or contract.get("workInProgress"):
                continue
            strings = (contract.get("paramOverrides") or {}).get("stringParamOverrides") or []
            title = pack.text(next((p.get("value") for p in strings if p and p.get("param") == "Title"), None))
            if not title:
                continue
            aUEC, calculated, rep, drops = None, False, {}, []
            for result in results(contract):
                kind = result["_Type_"]
                if kind == "ContractResult_Reward":
                    aUEC = (aUEC or 0) + ((result.get("contractReward") or {}).get("reward") or 0)
                elif kind == "ContractResult_CalculatedReward":
                    calculated = True
                elif kind == "ContractResult_LegacyReputation":
                    params = result.get("contractResultReputationAmounts") or {}
                    faction = factions.get(stem(params.get("factionReputation")))
                    amount = rep_amounts.get(stem(params.get("reward")))
                    if faction and amount:
                        rep[faction["name"]] = {"faction": faction, "amount": max(amount, rep.get(faction["name"], {}).get("amount", 0))}
                elif kind == "BlueprintRewards" and stem(result.get("blueprintPool")) in pools:
                    drops.append({"pool": stem(result.get("blueprintPool")), "chance": result.get("chance", 1)})
                elif kind == "ContractResult_Item" and result.get("entityClass"):
                    drops.append({"item": item(result["entityClass"]), "amount": result.get("amount", 1)})
                elif kind == "ContractResult_ItemsWeighting":
                    for structure in result.get("itemAwardStructure") or []:
                        for award in (structure or {}).get("awards") or []:
                            if award and award.get("entityClass"):
                                drops.append({"item": item(award["entityClass"]), "amount": award.get("amountToAward", 1)})
            parts = (contract.get("debugName") or "").lower().split("_")
            cards.append({
                "id": contract.get("id"),
                "text": title,
                "giver": giver,
                "system": next((part.title() for part in parts if part in SYSTEMS_IN_NAMES), None),
                "difficulty": next((DIFFICULTIES[part] for part in reversed(parts) if part in DIFFICULTIES), None),
                "aUEC": aUEC,
                "calculated": calculated and aUEC is None,
                "rep": list(rep.values()),
                "drops": drops,
            })
    used = {drop["pool"] for card in cards for drop in card["drops"] if "pool" in drop}
    kept = {key: value for key, value in pools.items() if key in used}
    named = {blueprint for pool in kept.values() for blueprint, _ in pool}
    return {
        "pools": kept,
        "blueprints": {key: blueprint_names.get(key) or {"key": "", "name": key.removeprefix("bp_craft_").replace("_", " ")} for key in sorted(named)},
        "missions": cards,
    }


def build_id(p4k: str) -> str:
    """`sc-alpha-4.4.0-live.12345` style name from build_manifest.id next to Data.p4k."""
    manifest = Path(p4k).parent / "build_manifest.id"
    try:
        data = json.loads(manifest.read_text(encoding="utf-8"))["Data"]
        return f"{data['Branch']}.{data['RequestedP4ChangeNum']}".lower()
    except (OSError, KeyError, ValueError):
        return "unknown"


def main(starbreaker: str, p4k: str, out_dir: str = "datapack") -> None:
    build = build_id(p4k)
    target = Path(out_dir) / build
    target.mkdir(parents=True, exist_ok=True)
    places = {}
    for line in (ROOT / "assets" / "locations.tsv").read_text(encoding="utf-8").splitlines():
        code, key, name = (line.split("\t") + ["", ""])[:3]
        places[code] = {"key": key, "name": name}
    with tempfile.TemporaryDirectory() as scratch:
        pack = Pack(starbreaker, p4k, Path(scratch))
        craft = crafting(pack)
        names = {blueprint["id"]: blueprint["text"] for blueprint in craft["blueprints"]}
        files = {"mining.json": mining(pack, places), "crafting.json": craft, "missions.json": missions(pack, names)}
    manifest = {"build": build, "files": {}}
    for name, data in files.items():
        body = json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        (target / name).write_bytes(body)
        manifest["files"][name] = hashlib.sha256(body).hexdigest()
        print(f"{name}: {len(body) // 1024} KiB")
    (target / "manifest.json").write_text(json.dumps(manifest, indent=1), encoding="utf-8")
    print(f"wrote {target}\n\nUpload (from StarWing/server):")
    for name in [*files, "manifest.json"]:
        key = "manifest.json" if name == "manifest.json" else f"{build}/{name}"
        print(f'npx wrangler r2 object put "starwing-data/{key}" --remote --file "{(target / name).resolve()}"')


if __name__ == "__main__":
    if len(sys.argv) not in (3, 4):
        sys.exit(__doc__)
    main(*sys.argv[1:])
