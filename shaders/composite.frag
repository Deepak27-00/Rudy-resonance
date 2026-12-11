#version 330
// Bloom step 3: image + weighted blur levels, then ACES tone mapping and sRGB output
// (the same maths as Three.js's UnrealBloomPass composite + OutputPass).

uniform sampler2D uImage;
uniform sampler2D uBloom0;
uniform sampler2D uBloom1;
uniform sampler2D uBloom2;
uniform sampler2D uBloom3;
uniform sampler2D uBloom4;
uniform float uWeights[5];

in vec2 vUv;
out vec4 fragColor;

vec3 RRTAndODTFit(vec3 v) {
    vec3 a = v * (v + 0.0245786) - 0.000090537;
    vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081;
    return a / b;
}

vec3 acesFilmic(vec3 color) {
    const mat3 ACESInputMat = mat3(
        vec3(0.59719, 0.07600, 0.02840),
        vec3(0.35458, 0.90834, 0.13383),
        vec3(0.04823, 0.01566, 0.83777));
    const mat3 ACESOutputMat = mat3(
        vec3(1.60475, -0.10208, -0.00327),
        vec3(-0.53108, 1.10813, -0.07276),
        vec3(-0.07367, -0.00605, 1.07602));
    color /= 0.6;
    color = RRTAndODTFit(ACESInputMat * color);
    return clamp(ACESOutputMat * color, 0.0, 1.0);
}

vec3 linearToSrgb(vec3 c) {
    return mix(pow(c, vec3(0.41666)) * 1.055 - 0.055, c * 12.92, vec3(lessThanEqual(c, vec3(0.0031308))));
}

void main() {
    vec3 color = texture(uImage, vUv).rgb;
    color += texture(uBloom0, vUv).rgb * uWeights[0];
    color += texture(uBloom1, vUv).rgb * uWeights[1];
    color += texture(uBloom2, vUv).rgb * uWeights[2];
    color += texture(uBloom3, vUv).rgb * uWeights[3];
    color += texture(uBloom4, vUv).rgb * uWeights[4];
    color = acesFilmic(color);
    // Tone mapping fades bright colours towards white; push them back out a little.
    float luma = dot(color, vec3(0.2126, 0.7152, 0.0722));
    color = clamp(mix(vec3(luma), color, 1.25), 0.0, 1.0);
    fragColor = vec4(linearToSrgb(color), 1.0);
}
