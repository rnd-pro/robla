// Raw RGBA on stdin -> exact lossless WebP on stdout (colour of fully transparent pixels kept), for storing the source
// images of build.mjs. Arguments: width height. Build: cc -O2 webpx.c -lwebp -o webpx
#include <stdio.h>
#include <stdlib.h>
#include <webp/encode.h>
int main(int argc, char **argv) {
  if (argc != 3) return 2;
  int w = atoi(argv[1]), h = atoi(argv[2]);
  size_t size = (size_t)w * h * 4;
  uint8_t *rgba = malloc(size);
  if (!rgba || fread(rgba, 1, size, stdin) != size) return 3;
  WebPConfig config; WebPPicture picture; WebPMemoryWriter writer;
  if (!WebPConfigInit(&config) || !WebPConfigLosslessPreset(&config, 6) || !WebPPictureInit(&picture)) return 4;
  config.exact = 1;
  picture.use_argb = 1; picture.width = w; picture.height = h;
  WebPMemoryWriterInit(&writer);
  picture.writer = WebPMemoryWrite; picture.custom_ptr = &writer;
  if (!WebPPictureImportRGBA(&picture, rgba, w * 4) || !WebPEncode(&config, &picture)) return 5;
  fwrite(writer.mem, 1, writer.size, stdout);
  return 0;
}
