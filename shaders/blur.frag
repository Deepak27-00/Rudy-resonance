#version 330
// Bloom step 2: 9-tap Gaussian blur along one direction (run twice: horizontal, then vertical).

uniform sampler2D uInput;
uniform vec2 uDirection;   // one texel step, along x or y

in vec2 vUv;
out vec4 fragColor;

void main() {
    const float SIGMA = 3.0;
    vec4 sum = vec4(0.0);
    float total = 0.0;
    for (int i = -4; i <= 4; i++) {
        float w = exp(-float(i * i) / (2.0 * SIGMA * SIGMA));
        sum += texture(uInput, vUv + uDirection * float(i) * 1.5) * w;
        total += w;
    }
    fragColor = sum / total;
}
