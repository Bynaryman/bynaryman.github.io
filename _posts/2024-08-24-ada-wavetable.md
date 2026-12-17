---
layout: post
title: Ada Wavetables
date: 2024-08-24 19:00:00
description: "Sampling my cat, Ada, for wavetable synthesis."
tags: videos art wavetable music synthesis
categories: arte-science
thumbnail: assets/img/ableton_waveforms.jpg
---

I set out to build a mega drone from a video and ended up sampling my cat. I was playing around with a Python library called [osc_gen](https://github.com/harveyormston/osc_gen) for crafting wavetables. I tweaked its visualization class and added this rotating 3D wireframe.

<div class="row mt-3">
    <div class="col-sm mt-3 mt-md-0">
        {% include video.liquid path="assets/video/rotation_movie.mp4" class="img-fluid rounded z-depth-2" title="Rotating wireframe of Ada’s 32 waveforms" loop=true %}
    </div>
</div>
<div class="caption text-center mt-2">
    **What my cat could sound like in 32 waves of 128 points each.**
</div>

I also wanted to play the wavetable in **Ableton Live**. For this, I split the generated WAV file into 1,024-point cycles. Live can interpolate between them or keep the table as is.

<div class="row mt-3">
    <div class="col-sm mt-3 mt-md-0">
        {% include figure.liquid loading="eager" path="assets/img/ableton_waveforms.jpg" class="img-fluid rounded z-depth-2" zoomable=true alt="Ada’s sampled waveforms in Ableton Live’s Wavetable instrument." %}
    </div>
</div>
<div class="caption text-center mt-2">
    **A few lines of code, and I can play Ada in Ableton Live 11.**
</div>
