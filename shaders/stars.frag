#version 330

out vec4 fragColor;

void main() {
    if (length(gl_PointCoord - 0.5) > 0.5) discard;
    fragColor = vec4(0.26, 0.23, 0.43, 0.6);   // #8c85b0 in linear colour
}
