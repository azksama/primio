//!HOOK OUTPUT
//!BIND HOOKED
//!SAVE PRIMIO_PANEL
//!WIDTH HOOKED.w 6 /
//!HEIGHT HOOKED.h 6 /
//!DESC Primio - reduce video for the open side panel
vec4 hook() {
    vec2 p = HOOKED_pos, d = HOOKED_pt * 1.6;
    return 0.25 * (HOOKED_tex(p+d) + HOOKED_tex(p-d)
                 + HOOKED_tex(p+vec2(-d.x,d.y)) + HOOKED_tex(p+vec2(d.x,-d.y)));
}

//!HOOK OUTPUT
//!BIND HOOKED
//!BIND PRIMIO_PANEL
//!DESC Primio - graduated side panel blur
vec4 hook() {
    vec2 p = PRIMIO_PANEL_pos;
    vec4 pixel = HOOKED_tex(HOOKED_pos);
    float edge = smoothstep(0.23,0.52,p.x);
    if (edge < 0.001) return pixel;
    vec3 glass = vec3(0.0);
    for (int i = -2; i <= 2; i++) {
        for (int j = -2; j <= 2; j++) {
            vec2 offset = vec2(float(i),float(j)) * PRIMIO_PANEL_pt * 1.45;
            glass += PRIMIO_PANEL_tex(p+offset).rgb * float((3-abs(i))*(3-abs(j)));
        }
    }
    return vec4(mix(pixel.rgb, glass * (0.50/81.0), edge), pixel.a);
}
