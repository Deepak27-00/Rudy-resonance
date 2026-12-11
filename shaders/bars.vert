#version 330
// One box, drawn 96 times (instancing). Each instance gets its own angle, height and colour.

in vec3 in_position;     // unit box, base at y = 0
in float in_angle;       // per instance
in float in_height;      // per instance
in vec3 in_color;        // per instance

uniform mat4 uProjection;
uniform mat4 uView;
uniform float uRingRadius;
uniform float uFloorY;

out vec3 vColor;

void main() {
    vec3 p = in_position * vec3(0.09, in_height, 0.09);
    // turn the bar to face outwards, then move it onto the circle
    float c = cos(-in_angle), s = sin(-in_angle);
    p = vec3(c * p.x + s * p.z, p.y, -s * p.x + c * p.z);
    p += vec3(cos(in_angle) * uRingRadius, uFloorY, sin(in_angle) * uRingRadius);
    gl_Position = uProjection * uView * vec4(p, 1.0);
    vColor = in_color;
}
