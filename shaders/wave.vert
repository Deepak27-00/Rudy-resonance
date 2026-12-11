#version 330

in vec3 in_position;   // unit ring in the XZ plane

uniform mat4 uProjection;
uniform mat4 uView;
uniform float uScale;
uniform float uFloorY;

void main() {
    gl_Position = uProjection * uView * vec4(in_position * uScale + vec3(0.0, uFloorY, 0.0), 1.0);
}
