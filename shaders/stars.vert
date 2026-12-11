#version 330

in vec3 in_position;

uniform mat4 uProjection;
uniform mat4 uView;
uniform float uPointScale;

void main() {
    vec4 mv = uView * vec4(in_position, 1.0);
    gl_PointSize = max(1.0, 0.25 * 400.0 * uPointScale / -mv.z);
    gl_Position = uProjection * mv;
}
