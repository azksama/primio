//!HOOK OUTPUT
//!BIND HOOKED
//!SAVE PRIMIO_SOFT
//!WIDTH HOOKED.w 4 /
//!HEIGHT HOOKED.h 4 /
//!DESC Primio - downsample video behind the controls
vec4 hook() {
    vec2 p = HOOKED_pos, d = HOOKED_pt;
    return 0.25 * (HOOKED_tex(p + d) + HOOKED_tex(p - d)
                 + HOOKED_tex(p + vec2(d.x, -d.y)) + HOOKED_tex(p + vec2(-d.x, d.y)));
}

//!HOOK OUTPUT
//!BIND HOOKED
//!BIND PRIMIO_SOFT
//!DESC Primio - soften the top and bottom of the picture
vec4 hook() {
    vec2 p = PRIMIO_SOFT_pos;
    float edge = max(1.0 - smoothstep(0.035, 0.25, p.y), smoothstep(0.59, 0.93, p.y));
    vec4 pixel = HOOKED_tex(HOOKED_pos);
    if (edge < 0.001) return pixel;
    vec2 r = PRIMIO_SOFT_pt * (0.65 + 1.15 * edge);
    vec3 glass = PRIMIO_SOFT_tex(p).rgb * 4.0;
    glass += (PRIMIO_SOFT_tex(p + vec2(r.x, 0.0)).rgb + PRIMIO_SOFT_tex(p - vec2(r.x, 0.0)).rgb
            + PRIMIO_SOFT_tex(p + vec2(0.0, r.y)).rgb + PRIMIO_SOFT_tex(p - vec2(0.0, r.y)).rgb) * 2.0;
    glass += PRIMIO_SOFT_tex(p + r).rgb + PRIMIO_SOFT_tex(p - r).rgb
           + PRIMIO_SOFT_tex(p + vec2(-r.x, r.y)).rgb + PRIMIO_SOFT_tex(p + vec2(r.x, -r.y)).rgb;
    return vec4(mix(pixel.rgb, glass * (1.0 / 16.0), edge), pixel.a);
}
