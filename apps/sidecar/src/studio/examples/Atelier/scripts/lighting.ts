type Time = "day" | "night";

// Keep the outline visible at dusk.
export function keyLight(time: Time) {
  const night = time === "night";
  return {
    color: night ? "#b7c0fc" : "#fff1ce",
    intensity: night ? 0.65 : 1.2,
  };
}
