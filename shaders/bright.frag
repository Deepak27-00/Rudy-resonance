#version 330
// Bloom step 1: keep only pixels brighter than the threshold.

uniform sampler2D uInput;
uniform float uThreshold;

in vec2 vUv;
out vec4 fragColor;

void main() {
    vec4 c = texture(uInput, vUv);
    float luma = dot(c.rgb, vec3(0.299, 0.587, 0.114));
    fragColor = c * smoothstep(uThreshold, uThreshold + 0.01, luma);
}
