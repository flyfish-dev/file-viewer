# PPTX flipV text rotation sample

`sample.pptx` is synthetic and license-safe. It contains one text box with:

```xml
<a:xfrm rot="10800000" flipV="1">...</a:xfrm>
```

`rot="10800000"` is 180° and `flipV="1"` mirrors the shape vertically.
PowerPoint renders the text upright because the two transforms cancel; the
renderer applied only the 180° rotation and showed the text upside down.

`before.jpg` and `after.jpg` were captured with `@file-viewer/pptx` 3.4.0 in a
minimal viewer at the same viewport and zoom. `after.jpg` uses the equivalent
of this change in the worker.
