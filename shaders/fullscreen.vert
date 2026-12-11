#version 330
// Shared by all post-processing passes: one big triangle covering the screen.

in vec2 in_position;
out vec2 vUv;

void main() {
    vUv = in_position * 0.5 + 0.5;
    gl_Position = vec4(in_position, 0.0, 1.0);
}
