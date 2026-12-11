// Cosine palette (Inigo Quilez). With the default frequency (2π) it repeats every 1.0, so the hue
// can drift forever. The four numbers come from the colour theme (themes.py) via
// visuals/palette.py, which has the same formula in Python.
uniform vec3 uPalPhase;
uniform float uPalAmplitude;
uniform float uPalFrequency;
uniform float uPalOffset;

vec3 palette(float t) {
    // Clamp at 0: an amplitude above 0.5 would otherwise produce negative light.
    return max(vec3(uPalOffset) + uPalAmplitude * cos(uPalFrequency * (t + uPalPhase)), 0.0);
}
