// Color treatments share one output palette. The other effects are independent.
export const colorEffects = ["off", "blueprint", "topography", "duotone"];
export function effectSettings(id) {
  const parts = typeof id === "string" ? id.split(",") : [];
  return {
    color: parts.find((p) => p !== "off" && colorEffects.includes(p)) ?? "off",
    relief: parts.includes("relief"),
    technical: parts.includes("technical"),
    ink: parts.includes("ink"),
  };
}
export function effectId({ relief, technical, color, ink }) {
  return [relief && "relief", technical && "technical", color !== "off" && color, ink && "ink"].filter(Boolean).join(",") || "off";
}
export function readEffect(id, fallback = "off") {
  const known = typeof id === "string" && id.split(",").some((p) => colorEffects.includes(p) || ["relief", "technical", "ink"].includes(p));
  return known ? effectId(effectSettings(id)) : fallback;
}
export function shapeEffect(id) {
  const { relief, technical } = effectSettings(id);
  return relief || technical;
}
