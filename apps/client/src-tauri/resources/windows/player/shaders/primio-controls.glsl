//!HOOK OUTPUT
//!BIND HOOKED
//!SAVE PRIMIO_HALF
//!WIDTH HOOKED.w 2 /
//!HEIGHT HOOKED.h 2 /
//!DESC Primio - Gaussian prefilter at 1/2 resolution
vec4 hook() {
    // Sigma 1 at half-pixel centres. Each bilinear read pairs the
    // Gaussian weights at 0.5 and 1.5 px, on both axes.
    vec2 p = HOOKED_pos;
    vec2 d = HOOKED_pt * 0.76894142;
    return 0.25 * (HOOKED_tex(p + d) + HOOKED_tex(p - d)
                 + HOOKED_tex(p + vec2(d.x, -d.y)) + HOOKED_tex(p + vec2(-d.x, d.y)));
}

//!HOOK OUTPUT
//!BIND PRIMIO_HALF
//!SAVE PRIMIO_QUARTER
//!WIDTH HOOKED.w 4 /
//!HEIGHT HOOKED.h 4 /
//!DESC Primio - Gaussian prefilter at 1/4 resolution
vec4 hook() {
    // Sigma 1 at half-pixel centres. Each bilinear read pairs the
    // Gaussian weights at 0.5 and 1.5 px, on both axes.
    vec2 p = PRIMIO_HALF_pos;
    vec2 d = PRIMIO_HALF_pt * 0.76894142;
    return 0.25 * (PRIMIO_HALF_tex(p + d) + PRIMIO_HALF_tex(p - d)
                 + PRIMIO_HALF_tex(p + vec2(d.x, -d.y)) + PRIMIO_HALF_tex(p + vec2(-d.x, d.y)));
}

//!HOOK OUTPUT
//!BIND PRIMIO_QUARTER
//!SAVE PRIMIO_HORIZONTAL
//!WIDTH HOOKED.w 4 /
//!HEIGHT HOOKED.h 4 /
//!DESC Primio - Gaussian controls horizontal
vec4 hook() {
    const float sigma = 2.5;
    vec2 p = PRIMIO_QUARTER_pos;
    vec2 stepUV = PRIMIO_QUARTER_pt * vec2(1.0, 0.0);
    vec4 sum = PRIMIO_QUARTER_tex(p);
    float norm = 1.0;
    // Pair adjacent taps in one linear read, symmetrically past 3 sigma.
    for (int i = 1; i < 8; i += 2) {
        vec2 distances = vec2(float(i), float(i + 1));
        vec2 weights = exp(-0.5 * distances * distances / (sigma * sigma));
        float w = weights.x + weights.y;
        vec2 offsetUV = stepUV * (float(i) + weights.y / w);
        sum += w * (PRIMIO_QUARTER_tex(p - offsetUV) + PRIMIO_QUARTER_tex(p + offsetUV));
        norm += 2.0 * w;
    }
    return sum / norm;
}

//!HOOK OUTPUT
//!BIND PRIMIO_HORIZONTAL
//!SAVE PRIMIO_GLASS
//!WIDTH HOOKED.w 4 /
//!HEIGHT HOOKED.h 4 /
//!DESC Primio - Gaussian controls vertical
vec4 hook() {
    const float sigma = 2.5;
    vec2 p = PRIMIO_HORIZONTAL_pos;
    vec2 stepUV = PRIMIO_HORIZONTAL_pt * vec2(0.0, 1.0);
    vec4 sum = PRIMIO_HORIZONTAL_tex(p);
    float norm = 1.0;
    // Pair adjacent taps in one linear read, symmetrically past 3 sigma.
    for (int i = 1; i < 8; i += 2) {
        vec2 distances = vec2(float(i), float(i + 1));
        vec2 weights = exp(-0.5 * distances * distances / (sigma * sigma));
        float w = weights.x + weights.y;
        vec2 offsetUV = stepUV * (float(i) + weights.y / w);
        sum += w * (PRIMIO_HORIZONTAL_tex(p - offsetUV) + PRIMIO_HORIZONTAL_tex(p + offsetUV));
        norm += 2.0 * w;
    }
    return sum / norm;
}

//!HOOK OUTPUT
//!BIND HOOKED
//!BIND PRIMIO_GLASS
//!DESC Primio - feather controls over the original picture
vec4 hook() {
    vec2 p = PRIMIO_GLASS_pos;
    vec4 pixel = HOOKED_tex(HOOKED_pos);
    float edge = max(1.0 - smoothstep(0.02, 0.29, p.y), smoothstep(0.55, 0.95, p.y));
    vec3 glass = PRIMIO_GLASS_tex(p).rgb;
    return vec4(mix(pixel.rgb, glass, edge), pixel.a);
}
