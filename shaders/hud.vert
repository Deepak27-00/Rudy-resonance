#version 330

in vec2 in_position;   // 0..1 unit square
uniform vec4 uRect;     // x, y, width, height in screen coordinates (-1..1)

void main() {
    gl_Position = vec4(uRect.xy + in_position * uRect.zw, 0.0, 1.0);
}
