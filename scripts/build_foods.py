"""
SubiPulse food database builder.

Every dish is CALCULATED from its ingredients instead of guessed:
  ingredient nutrients per 100 g (raw)  ×  grams used per serving  →  nutrients per serving.
Homemade and Hotel versions differ only in the recipe (oil/ghee, salt, portion), so the
difference is explicit and auditable. Basics (eggs, fruit, nuts…) use per-100 g reference values.

Reference values: USDA FoodData Central (SR Legacy) for most ingredients; Indian Food
Composition Tables (IFCT 2017, NIN) for Indian pulses, atta, rava, poha, ragi, paneer.
Salt contributes 387.6 mg sodium per gram (NaCl is 39.3 % sodium).
Run:  python3 scripts/build_foods.py   → writes src/health/data/foods.ts
"""
import json, re

K = ["kcal", "protein", "carbs", "fat", "fiber", "sugar", "satFat", "sodium", "iron", "calcium", "potassium", "vitC",
     "magnesium", "zinc", "vitA", "folate", "vitB12", "vitD"]
N = len(K)
VITC, FOLATE = 11, 15

# per 100 g raw/as-used:  kcal  P     C     F     fib   sug   sat   Na     Fe    Ca    K     vitC
ING = {
 "rice":        [365, 7.1, 80.0, 0.7, 1.3, 0.1, 0.2,   5, 0.8,  28,  115, 0],
 "atta":        [341, 12.1, 69.4, 1.7, 11.4, 0.4, 0.3, 2, 4.0,  30,  315, 0],
 "maida":       [364, 10.3, 76.3, 1.0, 2.7, 0.3, 0.2,  2, 1.2,  15,  107, 0],
 "rava":        [360, 12.7, 72.8, 1.1, 3.9, 0.0, 0.2,  1, 1.2,  17,  186, 0],
 "poha":        [346, 6.6, 76.9, 1.2, 1.6, 0.0, 0.3,   5, 2.7,  20,  110, 0],
 "oats":        [389, 16.9, 66.3, 6.9, 10.6, 1.0, 1.2, 2, 4.7,  54,  429, 0],
 "ragi":        [321, 7.2, 66.8, 1.9, 11.2, 0.0, 0.4, 11, 3.9, 364,  408, 0],
 "toor_dal":    [343, 21.7, 62.8, 1.5, 9.1, 0.0, 0.3, 17, 3.9,  73, 1100, 0],
 "moong_dal":   [348, 24.0, 59.9, 1.2, 8.2, 0.0, 0.3, 15, 3.9,  75, 1050, 0],
 "urad_dal":    [341, 24.0, 59.6, 1.6, 11.9, 0.0, 0.2, 38, 4.0, 138,  983, 0],
 "chickpea":    [364, 19.3, 60.7, 6.0, 17.4, 10.7, 0.6, 24, 6.2, 105,  875, 4],
 "rajma":       [333, 23.6, 60.0, 0.8, 24.9, 2.2, 0.1, 24, 8.2, 143, 1406, 4.5],
 "besan":       [387, 22.4, 57.8, 6.7, 10.8, 10.9, 0.7, 64, 4.9, 45, 846, 0],
 "soya_chunks": [345, 52.0, 33.0, 0.5, 13.0, 0.0, 0.1, 10, 10.0, 240, 1800, 0],
 "oil":         [884, 0, 0, 100, 0, 0, 14.0, 0, 0, 0, 0, 0],
 "ghee":        [900, 0, 0, 99.8, 0, 0, 62.0, 2, 0, 4, 5, 0],
 "butter":      [717, 0.9, 0.1, 81.1, 0, 0.1, 51.4, 576, 0, 24, 24, 0],
 "cream":       [340, 2.8, 2.7, 36.1, 0, 2.9, 23.0, 38, 0.1, 66, 95, 0.6],
 "cashew":      [553, 18.2, 30.2, 43.9, 3.3, 5.9, 7.8, 12, 6.7, 37, 660, 0.5],
 "peanut":      [567, 25.8, 16.1, 49.2, 8.5, 4.7, 6.3, 18, 4.6, 92, 705, 0],
 "coconut":     [354, 3.3, 15.2, 33.5, 9.0, 6.2, 29.7, 20, 2.4, 14, 356, 3.3],
 "onion":       [40, 1.1, 9.3, 0.1, 1.7, 4.2, 0, 4, 0.2, 23, 146, 7.4],
 "tomato":      [18, 0.9, 3.9, 0.2, 1.2, 2.6, 0, 5, 0.3, 10, 237, 13.7],
 "potato":      [77, 2.0, 17.5, 0.1, 2.2, 0.8, 0, 6, 0.8, 12, 425, 19.7],
 "veg_mix":     [32, 1.6, 6.5, 0.2, 2.6, 3.0, 0, 30, 0.6, 35, 250, 22],
 "spinach":     [23, 2.9, 3.6, 0.4, 2.2, 0.4, 0.1, 79, 2.7, 99, 558, 28.1],
 "raw_banana":  [89, 1.1, 22.8, 0.3, 2.6, 12.2, 0.1, 1, 0.3, 5, 358, 8.7],
 "chicken":     [143, 20.0, 0, 7.0, 0, 0, 2.0, 80, 0.9, 11, 230, 0],
 "mutton":      [150, 19.0, 0, 8.0, 0, 0, 3.5, 75, 2.5, 12, 330, 0],
 "fish":        [105, 20.0, 0, 2.5, 0, 0, 0.7, 60, 0.8, 30, 350, 0],
 "egg":         [143, 12.6, 0.7, 9.5, 0, 0.4, 3.1, 142, 1.75, 56, 138, 0],
 "paneer":      [258, 18.3, 1.2, 20.8, 0, 1.2, 13.0, 22, 0.2, 208, 100, 0],
 "curd":        [61, 3.5, 4.7, 3.3, 0, 4.7, 2.1, 46, 0.1, 121, 155, 0.5],
 "sugar":       [387, 0, 100, 0, 0, 100, 0, 1, 0, 1, 2, 0],
 "salt":        [0, 0, 0, 0, 0, 0, 0, 38758, 0, 24, 8, 0],
 "soy_sauce":   [53, 8.1, 4.9, 0.6, 0.8, 0.4, 0.1, 5493, 1.5, 33, 435, 0],
 "noodles_dry": [380, 10.5, 74.0, 4.5, 2.5, 2.0, 1.5, 300, 1.5, 20, 150, 0],
 "kuboos":      [275, 9.1, 55.7, 1.2, 2.2, 1.8, 0.2, 536, 2.6, 86, 120, 0],
 "mayo":        [680, 1.0, 0.6, 74.9, 0, 0.6, 11.7, 635, 0.2, 8, 20, 0],
 "dates":       [282, 2.5, 75.0, 0.4, 8.0, 63.4, 0, 2, 1.0, 39, 656, 0.4],
 "flax":        [534, 18.3, 28.9, 42.2, 27.3, 1.6, 3.7, 30, 5.7, 255, 813, 0.6],
}


# Extra micronutrients per 100 g:  Mg mg, Zn mg, vitamin A µg RAE, folate µg DFE, B12 µg, vitamin D µg
# (USDA FoodData Central SR Legacy; Indian unenriched flours/rice; IFCT 2017 where noted)
MICRO = {
 "rice": [25, 1.09, 0, 8, 0, 0], "atta": [137, 2.6, 0, 44, 0, 0], "maida": [22, 0.7, 0, 26, 0, 0],
 "rava": [47, 1.05, 0, 72, 0, 0], "poha": [25, 1.0, 0, 10, 0, 0], "oats": [177, 3.97, 0, 56, 0, 0],
 "ragi": [137, 2.3, 1, 34, 0, 0], "toor_dal": [122, 2.76, 3, 456, 0, 0], "moong_dal": [189, 2.68, 6, 625, 0, 0],
 "urad_dal": [267, 3.35, 1, 628, 0, 0], "chickpea": [115, 3.43, 3, 557, 0, 0], "rajma": [140, 2.79, 0, 394, 0, 0],
 "besan": [166, 2.81, 2, 437, 0, 0], "soya_chunks": [290, 2.46, 2, 305, 0, 0], "oil": [0, 0, 0, 0, 0, 0],
 "ghee": [0, 0.01, 840, 0, 0, 0], "butter": [2, 0.09, 684, 3, 0.17, 1.5], "cream": [7, 0.23, 411, 4, 0.16, 1.6],
 "cashew": [292, 5.78, 0, 25, 0, 0], "peanut": [168, 3.27, 0, 240, 0, 0], "coconut": [32, 1.1, 0, 26, 0, 0],
 "onion": [10, 0.17, 0, 19, 0, 0], "tomato": [11, 0.17, 42, 15, 0, 0], "potato": [23, 0.3, 0, 15, 0, 0],
 "veg_mix": [23, 0.45, 250, 40, 0, 0], "spinach": [79, 0.53, 469, 194, 0, 0], "raw_banana": [27, 0.15, 3, 20, 0, 0],
 "chicken": [23, 1.3, 30, 7, 0.37, 0.1], "mutton": [23, 4.0, 0, 5, 1.13, 0.1], "fish": [30, 0.5, 15, 10, 1.5, 2.5],
 "egg": [12, 1.29, 160, 47, 0.89, 2.0], "paneer": [20, 2.7, 180, 10, 0.6, 0.2], "curd": [12, 0.59, 27, 7, 0.37, 0.1],
 "sugar": [0, 0, 0, 0, 0, 0], "salt": [1, 0.1, 0, 0, 0, 0], "soy_sauce": [40, 0.4, 0, 14, 0, 0],
 "noodles_dry": [25, 0.6, 0, 20, 0, 0], "kuboos": [26, 0.84, 0, 60, 0, 0], "mayo": [1, 0.15, 20, 5, 0.1, 0.3],
 "dates": [54, 0.44, 7, 15, 0, 0], "flax": [392, 4.34, 0, 87, 0, 0],
}
assert set(MICRO) == set(ING), set(ING) ^ set(MICRO)
for _k in ING: ING[_k] = ING[_k] + MICRO[_k]

# Basics given with 12 values get these per-100 g extras.
EXTRA = {
 "Egg white (boiled)": [11, 0.03, 0, 4, 0.09, 0], "Tofu": [58, 1.57, 8, 29, 0, 0], "Banana": [27, 0.15, 3, 20, 0, 0],
 "Apple": [5, 0.04, 3, 3, 0, 0], "Guava": [22, 0.23, 31, 49, 0, 0], "Orange": [10, 0.07, 11, 30, 0, 0],
 "Papaya": [21, 0.08, 47, 37, 0, 0], "Watermelon": [10, 0.1, 28, 3, 0, 0], "Peanuts (roasted)": [176, 3.31, 0, 145, 0, 0],
 "Roasted chana": [140, 3.0, 5, 150, 0, 0], "Almonds": [270, 3.12, 0, 44, 0, 0], "Moong sprouts (raw)": [21, 0.41, 1, 61, 0, 0],
 "Whey protein (with water)": [150, 2.0, 0, 30, 1.5, 0], "Brown bread": [80, 1.5, 0, 50, 0, 0], "Peanut butter": [168, 2.51, 0, 87, 0, 0],
 "Marie biscuits": [20, 0.5, 0, 10, 0, 0], "Dark chocolate (70–85%)": [228, 3.31, 2, 12, 0.28, 0],
 "Cheese pizza": [24, 1.4, 70, 54, 0.5, 0.2], "Coconut water": [25, 0.1, 0, 3, 0, 0], "Sugarcane juice": [10, 0.1, 0, 0, 0, 0],
 "Black coffee": [3, 0.02, 0, 2, 0, 0],
}

def calc(parts):
    tot = [0.0] * N
    for name, g in parts:
        v = ING[name]
        for i in range(N):
            tot[i] += v[i] * g / 100
    return tot

def per100(vals, grams):
    return [x * 100 / grams for x in vals]

FOODS = []

# Cooking losses (USDA nutrient retention factors, boiled/simmered average)
RETAIN = {VITC: 0.55, FOLATE: 0.65}

def cooked(v):
    return [x * RETAIN.get(i, 1) for i, x in enumerate(v)]

def dish(name, aliases, category, label, grams, parts, note=""):
    v = cooked(calc(parts))
    FOODS.append(dict(name=name, aliases=aliases, category=category, serving=dict(label=label, grams=grams), per=v,
                      source="Recipe calculation (USDA / IFCT ingredients)", note=note))

def basic(name, aliases, category, label, grams, p100, source, note=""):
    if len(p100) == 12: p100 = list(p100) + EXTRA[name]
    assert len(p100) == N, name
    v = [x * grams / 100 for x in p100]
    FOODS.append(dict(name=name, aliases=aliases, category=category, serving=dict(label=label, grams=grams), per=v, source=source, note=note))

def both(base, aliases, label_home, grams_home, parts_home, label_hotel, grams_hotel, parts_hotel):
    dish(f"{base} (homemade)", aliases, "home", label_home, grams_home, parts_home)
    dish(f"{base} (hotel)", aliases, "hotel", label_hotel, grams_hotel, parts_hotel)

# ---------------- South Indian breakfast ----------------
both("Idli", ["idly"], "1 piece", 40, [("rice", 12), ("urad_dal", 4), ("salt", 0.3)],
                       "1 piece", 45, [("rice", 13.5), ("urad_dal", 4.5), ("salt", 0.4)])
both("Plain dosa", ["dosai", "dosa"], "1 dosa", 90, [("rice", 26), ("urad_dal", 9), ("oil", 4), ("salt", 0.5)],
                                       "1 dosa", 110, [("rice", 32), ("urad_dal", 11), ("oil", 8), ("salt", 0.8)])
both("Masala dosa", ["dosa"], "1 dosa", 190, [("rice", 26), ("urad_dal", 9), ("oil", 7), ("potato", 70), ("onion", 20), ("salt", 1.0)],
                               "1 dosa", 240, [("rice", 32), ("urad_dal", 11), ("oil", 12), ("butter", 4), ("potato", 90), ("onion", 25), ("salt", 1.5)])
dish("Rava dosa (hotel)", ["dosa"], "hotel", "1 dosa", 150, [("rava", 30), ("rice", 15), ("maida", 5), ("oil", 10), ("onion", 10), ("salt", 0.9)])
dish("Ragi dosa (homemade)", ["finger millet", "kezhvaragu", "dosa"], "home", "1 dosa", 80, [("ragi", 25), ("urad_dal", 5), ("oil", 3), ("salt", 0.5)])
both("Sambar", ["sambhar"], "1 bowl (150 g)", 150, [("toor_dal", 15), ("veg_mix", 50), ("onion", 10), ("tomato", 15), ("oil", 3), ("salt", 1.2)],
                             "1 bowl (150 g)", 150, [("toor_dal", 12), ("veg_mix", 45), ("onion", 10), ("tomato", 15), ("oil", 6), ("salt", 1.6)])
both("Coconut chutney", ["chutney"], "2 tbsp (30 g)", 30, [("coconut", 15), ("chickpea", 3), ("oil", 1), ("salt", 0.3)],
                                     "2 tbsp (30 g)", 30, [("coconut", 15), ("chickpea", 3), ("oil", 2), ("salt", 0.4)])
both("Pongal", ["ven pongal"], "1 cup (200 g)", 200, [("rice", 40), ("moong_dal", 15), ("ghee", 8), ("cashew", 3), ("salt", 1.0)],
                               "1 cup (200 g)", 200, [("rice", 38), ("moong_dal", 14), ("ghee", 14), ("cashew", 4), ("salt", 1.3)])
both("Upma", [], "1 cup (200 g)", 200, [("rava", 50), ("onion", 15), ("veg_mix", 20), ("oil", 7), ("salt", 1.0)],
                 "1 cup (200 g)", 200, [("rava", 48), ("onion", 15), ("veg_mix", 15), ("oil", 12), ("salt", 1.3)])
dish("Poha (homemade)", ["aval"], "home", "1 plate (180 g)", 180, [("poha", 50), ("onion", 20), ("potato", 20), ("peanut", 8), ("oil", 6), ("salt", 1.0)])
both("Medu vada", ["vadai", "vada", "uzhunthu vadai"], "1 piece", 50, [("urad_dal", 20), ("onion", 3), ("oil", 7), ("salt", 0.4)],
                                                       "1 piece", 60, [("urad_dal", 22), ("onion", 3), ("oil", 10), ("salt", 0.6)])

# ---------------- Breads ----------------
both("Chapati", ["roti", "chapathi", "phulka"], "1 chapati", 40, [("atta", 30), ("oil", 1.5), ("salt", 0.2)],
                                                "1 chapati", 45, [("atta", 33), ("ghee", 4), ("salt", 0.3)])
both("Parotta", ["porotta", "paratha"], "1 parotta", 80, [("maida", 50), ("oil", 7), ("salt", 0.5)],
                                        "1 parotta", 95, [("maida", 60), ("oil", 12), ("sugar", 1), ("salt", 0.7)])
both("Puri", ["poori"], "1 puri", 30, [("atta", 15), ("oil", 5), ("salt", 0.15)],
                        "1 puri", 35, [("atta", 17), ("oil", 7), ("salt", 0.2)])

# ---------------- Rice ----------------
basic("Steamed rice", ["white rice", "sadam", "choru", "rice"], "home", "1 cup cooked (160 g)", 160,
      per100(cooked(calc([("rice", 55)])), 160), "USDA (cooked from raw)")
both("Curd rice", ["thayir sadam"], "1 cup (200 g)", 200, [("rice", 40), ("curd", 100), ("oil", 2), ("salt", 1.0)],
                                    "1 cup (220 g)", 220, [("rice", 45), ("curd", 100), ("cream", 10), ("oil", 3), ("salt", 1.3)])
dish("Lemon rice (homemade)", [], "home", "1 cup (180 g)", 180, [("rice", 55), ("peanut", 8), ("oil", 7), ("salt", 1.0)])
both("Veg biryani", ["biriyani"], "1 plate (300 g)", 300, [("rice", 70), ("veg_mix", 80), ("onion", 30), ("curd", 15), ("oil", 10), ("salt", 1.8)],
                                  "1 plate (380 g)", 380, [("rice", 85), ("veg_mix", 80), ("onion", 40), ("curd", 20), ("oil", 12), ("ghee", 8), ("salt", 2.6)])
both("Chicken biryani", ["biriyani", "biryani"], "1 plate (330 g)", 330, [("rice", 70), ("chicken", 100), ("onion", 30), ("curd", 15), ("oil", 12), ("salt", 2.0)],
                                                 "1 plate (420 g)", 420, [("rice", 90), ("chicken", 120), ("onion", 40), ("curd", 20), ("oil", 14), ("ghee", 10), ("salt", 2.8)])
dish("Veg fried rice (hotel)", ["fried rice"], "hotel", "1 plate (280 g)", 280, [("rice", 70), ("veg_mix", 60), ("oil", 14), ("soy_sauce", 6), ("salt", 1.4)])
dish("Chicken fried rice (hotel)", ["fried rice"], "hotel", "1 plate (330 g)", 330, [("rice", 70), ("chicken", 70), ("egg", 25), ("veg_mix", 40), ("oil", 15), ("soy_sauce", 6), ("salt", 1.5)])
dish("Veg noodles (hotel)", ["hakka noodles"], "hotel", "1 plate (260 g)", 260, [("noodles_dry", 80), ("veg_mix", 60), ("oil", 14), ("soy_sauce", 8), ("salt", 1.2)])

# ---------------- Dal & curries ----------------
both("Dal (toor)", ["dal", "paruppu", "lentils", "dal fry"], "1 bowl (150 g)", 150, [("toor_dal", 30), ("onion", 15), ("tomato", 20), ("oil", 5), ("salt", 1.2)],
                                                                "1 bowl (150 g)", 150, [("toor_dal", 25), ("onion", 15), ("tomato", 20), ("ghee", 6), ("oil", 5), ("salt", 1.6)])
both("Rasam", [], "1 bowl (150 g)", 150, [("toor_dal", 5), ("tomato", 40), ("oil", 2), ("salt", 1.3)],
                  "1 bowl (150 g)", 150, [("toor_dal", 4), ("tomato", 40), ("oil", 3), ("salt", 1.7)])
both("Rajma", ["kidney beans"], "1 bowl (150 g)", 150, [("rajma", 35), ("onion", 25), ("tomato", 30), ("oil", 6), ("salt", 1.2)],
                                "1 bowl (150 g)", 150, [("rajma", 30), ("onion", 25), ("tomato", 30), ("oil", 8), ("butter", 4), ("salt", 1.7)])
both("Chana masala", ["chole", "chickpea curry"], "1 bowl (150 g)", 150, [("chickpea", 35), ("onion", 25), ("tomato", 30), ("oil", 6), ("salt", 1.2)],
                                                  "1 bowl (150 g)", 150, [("chickpea", 32), ("onion", 25), ("tomato", 30), ("oil", 12), ("salt", 1.7)])
both("Vegetable poriyal", ["poriyal", "thoran", "sabzi"], "1 bowl (100 g)", 100, [("veg_mix", 90), ("coconut", 8), ("oil", 4), ("salt", 0.8)],
                                                          "1 bowl (100 g)", 100, [("veg_mix", 85), ("coconut", 8), ("oil", 7), ("salt", 1.1)])
both("Potato curry", ["aloo", "urulai"], "1 bowl (150 g)", 150, [("potato", 120), ("onion", 15), ("oil", 7), ("salt", 1.0)],
                                         "1 bowl (150 g)", 150, [("potato", 115), ("onion", 15), ("oil", 12), ("salt", 1.4)])
dish("Kootu (homemade)", [], "home", "1 bowl (150 g)", 150, [("moong_dal", 15), ("veg_mix", 70), ("coconut", 10), ("oil", 2), ("salt", 1.0)])
both("Paneer butter masala", ["paneer"], "1 bowl (150 g)", 150, [("paneer", 80), ("tomato", 60), ("onion", 30), ("oil", 8), ("salt", 1.2)],
                                         "1 bowl (180 g)", 180, [("paneer", 80), ("tomato", 60), ("butter", 12), ("cream", 15), ("cashew", 8), ("oil", 5), ("sugar", 3), ("salt", 1.8)])
both("Palak paneer", ["paneer"], "1 bowl (150 g)", 150, [("paneer", 60), ("spinach", 120), ("onion", 20), ("oil", 7), ("salt", 1.1)],
                                 "1 bowl (180 g)", 180, [("paneer", 70), ("spinach", 120), ("onion", 20), ("butter", 8), ("cream", 10), ("oil", 5), ("salt", 1.6)])
both("Chicken curry", ["kozhi kuzhambu", "chicken gravy"], "1 bowl (180 g)", 180, [("chicken", 100), ("onion", 30), ("tomato", 25), ("oil", 8), ("salt", 1.2)],
                                                           "1 bowl (200 g)", 200, [("chicken", 100), ("onion", 35), ("tomato", 30), ("oil", 16), ("cream", 5), ("salt", 1.8)])
both("Mutton curry", ["mutton gravy"], "1 bowl (180 g)", 180, [("mutton", 100), ("onion", 40), ("tomato", 30), ("oil", 10), ("salt", 1.3)],
                                       "1 bowl (200 g)", 200, [("mutton", 100), ("onion", 40), ("tomato", 30), ("oil", 18), ("salt", 1.8)])
both("Fish curry", ["meen kuzhambu"], "1 bowl (180 g)", 180, [("fish", 100), ("onion", 25), ("tomato", 30), ("coconut", 10), ("oil", 7), ("salt", 1.3)],
                                      "1 bowl (200 g)", 200, [("fish", 100), ("onion", 25), ("tomato", 30), ("coconut", 12), ("oil", 13), ("salt", 1.8)])
both("Fish fry", ["meen varuval"], "1 piece", 90, [("fish", 80), ("besan", 4), ("oil", 6), ("salt", 0.8)],
                                   "1 piece", 100, [("fish", 85), ("besan", 6), ("oil", 10), ("salt", 1.1)])
both("Egg curry (2 eggs)", ["muttai kuzhambu", "egg gravy"], "1 bowl (200 g)", 200, [("egg", 100), ("onion", 40), ("tomato", 40), ("oil", 8), ("salt", 1.3)],
                                                             "1 bowl (220 g)", 220, [("egg", 100), ("onion", 40), ("tomato", 40), ("oil", 15), ("salt", 1.8)])
both("Egg omelette (2 eggs)", ["omelet", "omlet"], "1 omelette", 120, [("egg", 100), ("onion", 15), ("oil", 4), ("salt", 0.6)],
                                                   "1 omelette", 125, [("egg", 100), ("onion", 15), ("oil", 8), ("salt", 0.9)])
dish("Grilled chicken breast (homemade)", ["chicken breast"], "home", "100 g cooked", 100, [("chicken", 0), ("oil", 2), ("salt", 0.5)])
FOODS[-1]["per"] = [v + a for v, a in zip([165, 31, 0, 3.6, 0, 0, 1.0, 74, 1.0, 15, 256, 0, 29, 1.0, 9, 4, 0.34, 0.1], calc([("oil", 2), ("salt", 0.5)]))]
FOODS[-1]["source"] = "USDA (roasted breast) + oil & salt"
dish("Soya chunks curry (homemade)", ["meal maker", "soya"], "home", "1 bowl (from 40 g dry)", 160, [("soya_chunks", 40), ("onion", 20), ("tomato", 20), ("oil", 5), ("salt", 1.0)])

# ---------------- Thali / meals ----------------
def combine(name, aliases, category, label, items):
    tot = [0.0] * N; grams = 0
    for f, mult in items:
        food = next(x for x in FOODS if x["name"] == f)
        for i in range(N): tot[i] += food["per"][i] * mult
        grams += food["serving"]["grams"] * mult
    FOODS.append(dict(name=name, aliases=aliases, category=category, serving=dict(label=label, grams=round(grams)), per=tot,
                      source="Sum of components: " + " + ".join(f"{m:g}× {f}" for f, m in items)))

combine("Hostel thali (rice, sambar, poriyal, rasam, curd)", ["meals", "thali", "lunch meals", "hostel"], "hotel", "1 plate",
        [("Steamed rice", 1.6), ("Sambar (hotel)", 1), ("Vegetable poriyal (hotel)", 1), ("Rasam (hotel)", 0.7)])
FOODS[-1]["per"] = [a + b for a, b in zip(FOODS[-1]["per"], calc([("curd", 60)]))]
FOODS[-1]["serving"]["grams"] += 60
combine("Hotel full meals (unlimited style, typical plate)", ["meals", "south indian meals", "banana leaf"], "hotel", "1 plate",
        [("Steamed rice", 2.2), ("Sambar (hotel)", 1), ("Rasam (hotel)", 1), ("Vegetable poriyal (hotel)", 1), ("Kootu (homemade)", 0.8), ("Curd rice (hotel)", 0.4)])

# ---------------- Snacks (hotel / street) ----------------
dish("Samosa", ["samosa"], "hotel", "1 piece", 70, [("maida", 25), ("potato", 35), ("oil", 13), ("salt", 0.6)])
dish("Bajji", ["bhaji", "pakora", "vazhakkai bajji"], "hotel", "2 pieces", 70, [("besan", 15), ("raw_banana", 40), ("oil", 11), ("salt", 0.6)])
dish("Chicken shawarma roll", ["shawarma"], "hotel", "1 roll", 250, [("kuboos", 70), ("chicken", 90), ("mayo", 25), ("veg_mix", 30), ("oil", 5), ("salt", 1.5)])
dish("Protein ball (homemade)", ["protein balls", "laddu"], "home", "1 ball", 30, [("dates", 12), ("peanut", 8), ("oats", 6), ("flax", 2)],
     note="Generic recipe (dates, peanuts, oats, flax). Create your own food for your exact recipe.")

# ---------------- Basics (per 100 g references) ----------------
B = "USDA FoodData Central"
basic("Boiled egg", ["egg", "anda", "muttai"], "basic", "1 large egg", 50, ING["egg"], B)
basic("Egg white (boiled)", ["egg white"], "basic", "1 egg white", 33, [52, 10.9, 0.7, 0.2, 0, 0.7, 0, 166, 0.1, 7, 163, 0], B)
basic("Curd", ["thayir", "yogurt", "dahi"], "basic", "1 cup (150 g)", 150, ING["curd"], "IFCT / USDA")
basic("Buttermilk", ["moru", "chaas"], "basic", "1 glass (250 ml)", 250, per100(calc([("curd", 62), ("salt", 0.6)]), 250), "Recipe calculation (curd + water + salt)")
basic("Paneer", ["cottage cheese"], "basic", "100 g", 100, ING["paneer"], "IFCT 2017")
basic("Tofu", [], "basic", "100 g", 100, [144, 17.3, 2.8, 8.7, 2.3, 0.6, 1.3, 14, 2.7, 350, 237, 0], B)
basic("Banana", ["vazhaipazham"], "basic", "1 medium (118 g)", 118, [89, 1.1, 22.8, 0.3, 2.6, 12.2, 0.1, 1, 0.26, 5, 358, 8.7], B)
basic("Apple", [], "basic", "1 medium (182 g)", 182, [52, 0.26, 13.8, 0.17, 2.4, 10.4, 0, 1, 0.12, 6, 107, 4.6], B)
basic("Guava", ["koyya"], "basic", "1 medium (100 g)", 100, [68, 2.55, 14.3, 0.95, 5.4, 8.9, 0.3, 2, 0.26, 18, 417, 228], B)
basic("Orange", [], "basic", "1 medium (130 g)", 130, [47, 0.94, 11.75, 0.12, 2.4, 9.4, 0, 0, 0.1, 40, 181, 53.2], B)
basic("Papaya", [], "basic", "1 cup (145 g)", 145, [43, 0.47, 10.8, 0.26, 1.7, 7.8, 0.1, 8, 0.25, 20, 182, 60.9], B)
basic("Watermelon", [], "basic", "1 cup (152 g)", 152, [30, 0.61, 7.55, 0.15, 0.4, 6.2, 0, 1, 0.24, 7, 112, 8.1], B)
basic("Peanuts (roasted)", ["groundnut", "verkadalai"], "basic", "30 g handful", 30, [585, 24.4, 21.3, 49.7, 8.0, 4.2, 6.9, 6, 2.3, 54, 658, 0], B)
basic("Roasted chana", ["pottukadalai", "roasted gram"], "basic", "30 g", 30, [369, 22.5, 58.1, 5.2, 16.8, 9.0, 0.6, 24, 4.9, 58, 846, 0], "IFCT 2017")
basic("Almonds", ["badam"], "basic", "10 pieces (12 g)", 12, [579, 21.2, 21.6, 49.9, 12.5, 4.4, 3.8, 1, 3.7, 269, 733, 0], B)
basic("Oats (cooked with water)", ["oatmeal", "oats"], "basic", "1 bowl (40 g dry)", 40, ING["oats"], B)
basic("Moong sprouts (raw)", ["sprouts", "sprouts salad"], "basic", "1 cup (100 g)", 100, [30, 3.0, 5.9, 0.2, 1.8, 4.1, 0, 6, 0.9, 13, 149, 13.2], B)
basic("Soya chunks (dry)", ["meal maker", "nutrela"], "packaged", "50 g dry", 50, ING["soya_chunks"], "Nutrela label")
basic("Whey protein (with water)", ["whey", "protein shake"], "packaged", "1 scoop (30 g)", 30, [400, 78, 8, 5, 0, 5, 3, 160, 1, 400, 520, 0], "Typical whey concentrate label")
basic("Brown bread", ["bread"], "packaged", "2 slices (50 g)", 50, [250, 10, 43, 3.4, 6.0, 5.0, 0.8, 470, 2.5, 160, 250, 0], "Typical Indian brown bread label")
basic("Peanut butter", [], "packaged", "1 tbsp (16 g)", 16, [588, 25, 20, 50, 6, 9, 10, 430, 1.9, 43, 558, 0], B)
basic("Marie biscuits", ["biscuit"], "packaged", "4 pieces (25 g)", 25, [440, 7.5, 75, 12, 1.5, 22, 6, 360, 2.0, 30, 120, 0], "Typical Marie biscuit label")
basic("Dark chocolate (70–85%)", ["chocolate"], "packaged", "20 g", 20, [598, 7.8, 45.9, 42.6, 10.9, 24, 24.5, 20, 11.9, 73, 715, 0], B)
basic("Cheese pizza", ["pizza"], "hotel", "1 slice (107 g)", 107, [266, 11.4, 33.3, 9.7, 2.3, 3.6, 4.5, 598, 2.4, 188, 172, 1.2], B)
basic("Coconut water", ["ilaneer", "tender coconut"], "basic", "1 glass (240 ml)", 240, [19, 0.72, 3.7, 0.2, 1.1, 2.6, 0.2, 105, 0.29, 24, 250, 2.4], B)
basic("Sugarcane juice", ["karumbu juice"], "hotel", "1 glass (250 ml)", 250, [68, 0, 17, 0, 0, 16.5, 0, 6, 0.4, 8, 60, 0], "Typical street juice (no ice) estimate")
basic("Black coffee", ["coffee"], "basic", "1 cup (240 ml)", 240, [1, 0.1, 0, 0, 0, 0, 0, 2, 0, 2, 49, 0], B)

# ---------------- write ----------------
def slug(s): return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")
out = []
for f in FOODS:
    assert len(f["per"]) == N, f["name"]
    per = dict(zip(K, [round(x, 2 if i in (1, 2, 3, 4, 5, 6, 8, 13, 16, 17) else 1) for i, x in enumerate(f["per"])]))
    item = dict(id=slug(f["name"]), name=f["name"], aliases=f["aliases"], category=f["category"], serving=f["serving"], per=per, source=f["source"])
    if f.get("note"): item["note"] = f["note"]
    out.append(item)
ids = [o["id"] for o in out]
assert len(set(ids)) == len(ids), "duplicate ids"
for o in out:
    p = o["per"]; atw = 4 * p["protein"] + 4 * p["carbs"] + 9 * p["fat"] + 2 * p["fiber"]
    assert abs(atw - p["kcal"]) <= max(20, 0.15 * p["kcal"]), (o["name"], p["kcal"], round(atw))
ts = "// GENERATED by scripts/build_foods.py — do not edit by hand.\n// Dishes are calculated from ingredients (USDA FoodData Central / IFCT 2017 values per 100 g).\nimport type { FoodItem } from './foodTypes';\n\nexport const FOODS: FoodItem[] = " + json.dumps(out, indent=1, ensure_ascii=False) + ";\n"
open("src/health/data/foods.ts", "w").write(ts)
print(len(out), "foods written")
for o in out:
    p = o["per"]; print(f'{o["name"][:40]:<40} {p["kcal"]:>5.0f}kcal P{p["protein"]:>5.1f} Na{p["sodium"]:>5.0f} Fe{p["iron"]:>4.1f} Ca{p["calcium"]:>4.0f} Mg{p["magnesium"]:>4.0f} Zn{p["zinc"]:>4.1f} A{p["vitA"]:>4.0f} Fol{p["folate"]:>4.0f} B12{p["vitB12"]:>4.2f} D{p["vitD"]:>4.1f} C{p["vitC"]:>4.0f}')
