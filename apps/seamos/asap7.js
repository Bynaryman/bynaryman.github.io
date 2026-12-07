// Elevations and thicknesses are in micrometres. The front-end mask elevations
// are illustrative. BEOL thicknesses follow Table II of the ASAP7 design flows
// paper: https://pages.hmc.edu/harris/research/asap7.pdf
const masks = new Map();
function mask(layer, name, z, thickness, level, slot, hidden = false) {
  masks.set(layer, { name, z, thickness, level, slot, hidden });
}
mask(1, "N-well", 0, 0.006, 0, 0);
mask(11, "Active", 0.006, 0.006, 1, 1);
mask(2, "Fin", 0.012, 0.032, 2, 1);
mask(7, "Gate", 0.012, 0.052, 3, 2);
mask(17, "Source/drain local interconnect", 0.044, 0.032, 4, 3);
mask(16, "Gate local interconnect", 0.064, 0.012, 4, 3);
mask(18, "Via 0", 0.076, 0.024, 5, 4);
mask(10, "Gate cut", 0.064, 0.001, 3, 2, true);
for (const [layer, name] of [
  [12, "N-select"],
  [13, "P-select"],
  [88, "Source/drain implant"],
  [97, "Super-low Vt"],
  [98, "Low Vt"],
  [99, "SRAM marker"],
  [110, "SRAM Vt"],
]) {
  mask(layer, name, 0.006, 0.001, 1, 1, true);
}
for (const [layer, name] of [
  [31, "Placement blockage"],
  [100, "Cell boundary"],
  [235, "Die boundary"],
]) {
  mask(layer, name, 0, 0.001, 0, 0, true);
}
let metalBase = 0.1;
const metalIds = [19, 20, 30, 40, 50, 60, 70, 80, 90];
for (const [i, layer] of metalIds.entries()) {
  const thickness = [0.036, 0.036, 0.036, 0.048, 0.048, 0.064, 0.064, 0.08, 0.08][i];
  const level = 6 + 2 * i;
  mask(layer, "Metal " + (i + 1), metalBase, thickness, level, i % 2 === 0 ? 3 : 5);
  metalBase += thickness;
  if (i < metalIds.length - 1) {
    const height = thickness * 1.1;
    mask(i === 0 ? 21 : layer + 5, "Via " + (i + 1), metalBase, height, level + 1, 4);
    metalBase += height;
  }
}

export function asap7Mask(layer, datatype) {
  const base = masks.get(layer);
  if (datatype === 0 && base) return base;
  const pin = datatype === 251,
    label = datatype === 2;
  return {
    name: (base?.name ?? "Layer " + layer) + (pin ? " pin" : label ? " label" : ""),
    z: (base?.z ?? 0) + (base?.thickness ?? 0),
    thickness: 0.001,
    level: base?.level ?? 0,
    slot: base?.slot ?? 0,
    hidden: pin || label,
  };
}
