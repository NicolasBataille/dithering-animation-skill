// Compile des shaders GLSL avec l'OpenGL de macOS (contexte hors écran, logiciel si besoin).
#define GL_SILENCE_DEPRECATION
#include <OpenGL/OpenGL.h>
#include <OpenGL/gl3.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
static char *slurp(const char *p) { FILE *f = fopen(p, "rb"); if (!f) return NULL; fseek(f, 0, SEEK_END); long n = ftell(f); fseek(f, 0, SEEK_SET); char *b = malloc(n + 1); fread(b, 1, n, f); b[n] = 0; fclose(f); return b; }
int main(int argc, char **argv) {
  CGLPixelFormatAttribute attrs[] = { kCGLPFAOpenGLProfile, (CGLPixelFormatAttribute)kCGLOGLPVersion_GL4_Core, kCGLPFAAllowOfflineRenderers, (CGLPixelFormatAttribute)0 };
  CGLPixelFormatObj pf; GLint npf;
  CGLError e = CGLChoosePixelFormat(attrs, &pf, &npf);
  if (e || !pf) {
    CGLPixelFormatAttribute sw[] = { kCGLPFAOpenGLProfile, (CGLPixelFormatAttribute)kCGLOGLPVersion_GL4_Core, kCGLPFARendererID, (CGLPixelFormatAttribute)kCGLRendererGenericFloatID, (CGLPixelFormatAttribute)0 };
    e = CGLChoosePixelFormat(sw, &pf, &npf);
    if (e || !pf) { fprintf(stderr, "pixel format: %s\n", CGLErrorString(e)); return 2; }
  }
  CGLContextObj ctx; e = CGLCreateContext(pf, NULL, &ctx);
  if (e) { fprintf(stderr, "context: %s\n", CGLErrorString(e)); return 2; }
  CGLSetCurrentContext(ctx);
  printf("GL %s | GLSL %s | %s\n", glGetString(GL_VERSION), glGetString(GL_SHADING_LANGUAGE_VERSION), glGetString(GL_RENDERER));
  int bad = 0;
  for (int i = 1; i < argc; i++) {
    char *src = slurp(argv[i]); if (!src) { fprintf(stderr, "lecture %s\n", argv[i]); return 2; }
    GLenum type = strstr(argv[i], ".vert") ? GL_VERTEX_SHADER : GL_FRAGMENT_SHADER;
    GLuint s = glCreateShader(type); const char *p = src; glShaderSource(s, 1, &p, NULL); glCompileShader(s);
    GLint ok = 0; glGetShaderiv(s, GL_COMPILE_STATUS, &ok);
    char log[8192]; GLsizei n = 0; glGetShaderInfoLog(s, sizeof log, &n, log);
    printf("%s %s\n", ok ? "OK  " : "FAIL", argv[i]); if (n) printf("%s\n", log);
    if (!ok) bad++;
  }
  return bad ? 1 : 0;
}
