// Grid order in the asset: rest depth, materials, muscles, 5 × 3 calibrated views,
// then two independent roll samples. Displacements are measured at 512 px.
const parts = `
const int BODY = 0, HEAD = 1, UPDO = 2, STRANDS = 3;
uniform highp ivec4 enabled;
`;

/** WebGL 2 vertex shader for the registered layer grid and material motion. */
export const surfaceVertex = `#version 300 es
precision highp float;
precision highp sampler2DArray;
${parts}
uniform sampler2D seams;
flat out highp int part;
out vec4 attachment;
out vec2 hairShift;
uniform sampler2DArray field;
uniform sampler2DArray poses;
uniform vec4 accents;
uniform vec4 sight;
uniform vec3 rotation;
uniform vec4 lips, muscles;
uniform vec3 bun, sweep, curlLeft, curlRight, collar;
uniform float breath;
uniform vec2 cell, framing;
uniform vec4 joint;
out vec4 viewA, viewB;
out vec4 visibility;
out vec4 expressionViews;
out vec4 material;
out vec4 tissue;
out vec3 point;
out vec3 rest;
out vec2 shadow;

vec4 sampleField(int slot) {
  return texelFetch(field, ivec3(gl_VertexID % 129, gl_VertexID / 129, slot), 0);
}
// XYZ are signed offsets in eighths of a pixel. W protects lid closure.
vec3 musclePose(int index) {
  vec4 delta = texelFetch(poses, ivec3(gl_VertexID % 129, gl_VertexID / 129, index), 0);
  float lid = mix(sight.z, sight.w, smoothstep(60., 68., float(gl_VertexID % 129)));
  return (delta.xyz * 255. - 128.) * .125 * (1. - delta.w * smoothstep(0., 4., lid));
}
vec3 expressionOffset(vec2 cue) {
  if (cue.y <= 0.) return vec3(0.);
  int i = int(cue.x) * 3;
  if (cue.y <= .35) return musclePose(i) * (cue.y / .35);
  if (cue.y <= .68) return mix(musclePose(i), musclePose(i+1), (cue.y-.35)/.33);
  return mix(musclePose(i+1), musclePose(i+2), (cue.y-.68)/.32);
}
float drive(vec3 segments, float weight) {
  float t = clamp(weight * 3., 0., 3.);
  float v = mix(0., segments.x, min(t, 1.));
  v = mix(v, segments.y, clamp(t - 1., 0., 1.));
  return mix(v, segments.z, max(0., t - 2.));
}
float exposed(vec4 fieldValue) {
  return .14 + .86 * fieldValue.z * fieldValue.w;
}
mat2 spin(float r) {
  return mat2(cos(r), sin(r), -sin(r), cos(r));
}
vec3 rotateSurface(vec3 p, vec2 angles) {
  p.xz = spin(-angles.x) * p.xz;
  p.yz = spin(angles.y) * p.yz;
  return p;
}
void main() {
  part = gl_InstanceID;
  if (enabled[part] == 0) {
    gl_Position = vec4(2.,2.,2.,1.);
    return;
  }
  attachment = texelFetch(seams,ivec2(gl_VertexID % 129, gl_VertexID / 129),0);
  vec2 uv = vec2(gl_VertexID % 129, gl_VertexID / 129) / 128.;
  vec4 geom = sampleField(0);
  material = sampleField(1);
  tissue = sampleField(2);
  vec2 f = vec2(2.,1.) + rotation.xy / vec2(.12,.14) - cell;
  int start = 3 + int(cell.x) * 3 + int(cell.y);
  vec4 a = sampleField(start), b = sampleField(start+3);
  vec4 c = sampleField(start+1), d = sampleField(start+4);
  viewA = uv.xyxy + vec4(a.xy,b.xy) / 512.;
  viewB = uv.xyxy + vec4(c.xy,d.xy) / 512.;
  visibility = vec4(exposed(a),exposed(b),exposed(c),exposed(d));
  vec4 edge = sampleField(rotation.x < 0. ? 4 : 16);
  expressionViews = vec4(uv,uv + edge.xy / 512.);
  vec2 displacement = mix(mix(a.xy,b.xy,f.x),mix(c.xy,d.xy,f.x),f.y);
  vec2 roll = sampleField(rotation.z < 0. ? 18 : 19).xy * abs(rotation.z) / .08;
  vec2 base = uv * 512.;
  vec3 anchor = vec3(base - vec2(256,208), geom.x + 88.);
  vec2 lo = (cell - vec2(2,1)) * vec2(.12,.14);
  // A curved surface between calibrated poses. Only apply the residual here,
  // since view correspondence already contains the full rotation at each corner.
  vec3 projected = rotateSurface(anchor, rotation.xy);
  vec3 chord = mix(
    mix(rotateSurface(anchor,lo),rotateSurface(anchor,lo+vec2(.12,0)),f.x),
    mix(rotateSurface(anchor,lo+vec2(0,.14)),rotateSurface(anchor,lo+vec2(.12,.14)),f.x),f.y);
  float falloff = geom.z * geom.y;
  vec2 motion = displacement + roll + (projected.xy - chord.xy) * falloff;
  float side = smoothstep(.45,.55,uv.x);
  // The attachment, not the spread of the physics weights, owns the skin.
  // A strand can cross an ear without moving a single vertex of the ear.
  float wave = drive(sweep, material.y) * attachment.z;
  float curl = drive(mix(curlLeft,curlRight,side),attachment.y);
  float top = drive(bun,material.x);
  float cloth = drive(collar,material.w) * attachment.w;
  hairShift = vec2(top + wave, curl);
  float lowerBody = smoothstep(.59,.86,uv.y);
  float free = smoothstep(.0,.07,min(uv.y,1.-uv.y));
  motion.y -= free * breath * .46;
  shadow = vec2(0., geom.y);
  if (part == BODY) {
    // Pull the neck under the chin in the common moving frame. Release
    // the fit above the lapels and keep the outer shoulder contour fixed.
    float radius = abs(base.x - 256.);
    float support = 1. - smoothstep(62.,86.,radius);
    float edge = base.x < 256. ? joint.z : joint.w;
    if (edge > 0.) {
      float wing = 1. - smoothstep(80.,100.,radius);
      support = mix(wing,support,smoothstep(edge,edge+48.,base.y));
    }
    shadow.x = joint.y * support * (1. - smoothstep(joint.x,joint.x+50.,base.y));
    motion.y -= shadow.x;
    motion.x += free * lowerBody * (rotation.x * 8. + cloth);
    motion.y -= free * (breath * lowerBody * 1.7 + .42 * cloth);
    material.rgb = vec3(0.);
  } else if (part == UPDO) {
    motion += vec2(hairShift.x, -.09 * top);
    material = vec4(material.x, material.y * attachment.z, 0., 0.);
  } else if (part == STRANDS) {
    motion += vec2(curl, .18 * (side * 2. - 1.) * curl);
    material = vec4(0.,0.,attachment.y,0.);
  } else {
    material = vec4(0.);
  }
  tissue *= part == HEAD ? attachment.x : 0.;
  float brow = tissue.b * (muscles.x + (side-.5) * muscles.y * .23);
  float cheeks = tissue.r * (1. - tissue.g);
  float flank = smoothstep(.036,.135,abs(uv.x - .5));
  motion.y -= brow * 4.2;
  motion.y += cheeks * (muscles.z * 2. - flank * muscles.w * 3.2);
  motion.x += cheeks * flank * (side-.5) * (muscles.w * 3.2 + muscles.z);
  float depth = geom.x + (projected.z - anchor.z) * falloff;
  if (part == HEAD && accents.y + accents.w > 0.) {
    vec3 offset = expressionOffset(accents.xy) + expressionOffset(accents.zw);
    offset *= attachment.x / max(1., accents.y + accents.w);
    // Keep the lip corners free to move inward on rounded vowels.
    offset.x *= 1. - .75 * tissue.r * smoothstep(.15, .85, -lips.y);
    vec3 face = rotateSurface(offset, rotation.xy);
    motion += spin(rotation.z) * face.xy;
    depth += face.z;
  }
  depth += cheeks * (flank * muscles.w * 3. + lips.x * 1.6) + brow;
  depth += material.w * breath * 1.8 + material.z * curl * .3;
  rest = vec3(base,geom.x);
  point = vec3(base + motion, depth);
  vec2 framed = (point.xy / 512. - vec2(.5,0.)) * framing.x + vec2(.5,framing.y);
  gl_Position = vec4(framed * vec2(2.,-2.) + vec2(-1,1),-depth/512.,1.);
}`;

/** WebGL 2 fragment shader for pose sampling, lighting and review overlays. */
export const surfaceFragment = `#version 300 es
precision highp float;
${parts}
flat in highp int part;
in vec4 attachment;
in vec2 hairShift;
uniform highp sampler2DArray artwork;
in vec4 viewA, viewB, visibility, expressionViews, material, tissue;
in vec3 point, rest;
in vec2 shadow;
uniform vec3 rotation;
uniform vec2 cell;
uniform vec4 lips, sight;
uniform vec2 bust;
uniform sampler2D views, front, left, right;
uniform highp sampler2DArray contact, gaze;
uniform int debugLayer;
out vec4 color;

vec3 readTile(sampler2D sheet, vec2 grid, float slot, vec2 p) {
  vec2 bound = grid * .5 / vec2(textureSize(sheet,0));
  vec2 pos = clamp(p, bound, 1.-bound);
  vec2 at = vec2(mod(slot,grid.x),floor(slot/grid.x));
  return texture(sheet,(at+pos)/grid).rgb;
}
vec3 head() {
  vec2 grid = vec2(4);
  vec2 f = vec2(2.,1.) + rotation.xy / vec2(.12,.14) - cell;
  vec4 w = vec4(1.-f.x,f.x,1.-f.x,f.x) * vec4(1.-f.y,1.-f.y,f.y,f.y) * visibility;
  w /= dot(w,vec4(1.));
  float i = cell.x * 3. + cell.y;
  return w.x * readTile(views,grid,i,viewA.xy) + w.y * readTile(views,grid,i+3.,viewA.zw)
       + w.z * readTile(views,grid,i+1.,viewB.xy) + w.w * readTile(views,grid,i+4.,viewB.zw);
}
vec3 pose(sampler2D s,float i,vec2 p) {
  // Lip transport and view registration use the entire restored frame. Convert to
  // the packed expression window only at the final lookup, including for eyelids.
  vec2 local = (p * 1080. - vec2(284.,328.)) / vec2(512.,432.);
  return readTile(s,vec2(8),i,local);
}
// Each angle has four pairs of offsets from the central gaze and seven
// bidirectional lid transitions, measured in eighths of a restored pixel.
vec4 eyeFlow(vec2 p,float index) {
  vec2 at = (p * 1080. - vec2(284.,328.)) / vec2(512.,256.);
  return (texture(gaze,vec3(at,index))*255.-128.) / (8.*1080.);
}
vec2 offsetAt(vec2 p,float index,float direction) {
  vec4 pair = eyeFlow(p,index);
  return direction < 0. ? pair.xy : pair.zw;
}
vec3 eyesAt(sampler2D sheet,vec2 p,float page) {
  float first = page * 11.;
  float lid = mix(sight.z,sight.w,smoothstep(.46,.54,expressionViews.x));
  // The outermost gaze samples hide the iris behind the corner of the eye.
  // Use the inner three columns, easing the control near its physical limit.
  vec2 side = mix(vec2(-1.),vec2(1.),step(vec2(0.),sight.xy));
  vec2 f = abs(sight.xy);
  f.x = 1. - (1.-f.x)*(1.-f.x)*(1.-f.x);
  vec2 dx = offsetAt(p,first,side.x);
  vec2 dy = offsetAt(p,first+1.,side.y);
  vec2 diagonal = offsetAt(p,first+(side.y < 0. ? 2. : 3.),side.x);
  vec2 travel = mix(dx*f.x,mix(dy,diagonal,f.x),f.y);
  vec2 q = p - travel;
  vec3 openEye = mix(
    mix(pose(sheet,42.,q),pose(sheet,42.+side.x,q+dx),f.x),
    mix(pose(sheet,42.+5.*side.y,q+dy),pose(sheet,42.+5.*side.y+side.x,q+diagonal),f.x),f.y);
  if (lid <= 0.) return openEye;
  // Carry the gaze under the closing lid. Stock lid poses look straight ahead.
  vec2 under = p - travel * (1. - smoothstep(1.,5.,lid));
  float i = min(floor(lid),6.);
  float t = lid-i;
  vec4 shift = eyeFlow(under,first+4.+i);
  vec3 blink = mix(pose(sheet,50.+i,under-t*shift.xy),
                   pose(sheet,51.+i,under-(1.-t)*shift.zw),t);
  return mix(openEye,blink,smoothstep(0.,1.,lid));
}
float shape(float x) {
  float v = abs(x);
  return 2. + sign(x) * (min(1.,v*3.) + max(0.,v*1.5-.5));
}
// Use the visible, pitch-corrected neutral at this pixel. Subtracting the
// straight-ahead neutral a second time leaves the outline of a resting eyelid.
vec3 animate(sampler2D sheet,vec2 p,vec2 influence,vec3 neutral,float page) {
  vec3 delta = vec3(0.);
  if (influence.x > .001) {
    float amount = min(4.,lips.x*8.) + max(0.,lips.x*4.-2.);
    // Align adjacent jaw positions before interpolation to avoid a double lip
    // or a second edge on the teeth. The offsets come from the full poses.
    vec2 at = vec2(shape(lips.y),amount);
    vec2 lo = min(floor(at),vec2(3,5));
    vec2 f = at-lo;
    float i = lo.x + 5.*lo.y;
    vec4 field = texture(contact,vec3(p,page*35.+i));
    field = (field*255.-128.) / (8.*512.);
    vec2 q = p - field.xy*f.x - field.zw*f.y;
    vec2 r = q + field.zw;
    vec3 jaw = mix(mix(pose(sheet,i,q),pose(sheet,i+1.,q+field.xy),f.x),
                   mix(pose(sheet,i+5.,r),pose(sheet,i+6.,r+field.xy),f.x),f.y);
    delta += (jaw - neutral) * influence.x;
  }
  if (influence.y > .001) {
    delta += (eyesAt(sheet,p,page) - neutral) * influence.y;
  }
  return delta;
}
vec3 normalAt(vec3 pt) {
  vec3 v = normalize(cross(dFdx(pt),dFdy(pt)));
  return v.z < 0. ? -v : v;
}
vec3 expression() {
  vec3 base = head();
  vec2 weights = smoothstep(vec2(.065),vec2(.46,.40),tissue.rg);
  weights /= max(1.,weights.x+weights.y);
  vec3 delta = animate(front,expressionViews.xy,weights,base,1.);
  if (abs(rotation.x) > .001 && max(weights.x,weights.y) > .001) {
    vec3 turned = rotation.x < 0. ? animate(left,expressionViews.zw,weights,base,0.)
                                  : animate(right,expressionViews.zw,weights,base,2.);
    delta = mix(delta,turned,smoothstep(.03,.24,abs(rotation.x)));
  }
  return base + delta;
}
float shade(int caster,vec2 offset,float level) {
  if (enabled[caster] == 0) return 0.;
  return textureLod(artwork,vec3((rest.xy-offset)/512.,float(caster)),level).a;
}
void main() {
  vec3 light = normalize(vec3(-.38,-.65,1.));
  // Ratio of signed triangle areas in the material and projected portrait.
  // Differentiate before the silhouette discard to retain valid quad derivatives.
  mat2 base = mat2(dFdx(rest.xy), dFdy(rest.xy));
  mat2 posed = mat2(dFdx(point.xy), dFdy(point.xy));
  float area = determinant(posed) / determinant(base);
  float diffuse = dot(normalAt(point)-normalAt(rest),light);
  // Round off the lower silhouette in the tour. Filter premultiplied
  // clothing through its mip chain, keeping the head and loose hair sharp.
  float feather = 0.;
  if (part == BODY && bust.x > 0.) {
    vec2 d = vec2(abs(point.x / 512. - .5), max(0.,point.y / 512. - .6));
    d /= vec2(bust.x, bust.y - .6);
    feather = smoothstep(.32,1.,length(d*d));
  }
  vec4 layer = texture(artwork, vec3(rest.xy / 512., float(part)), 4.5*feather);
  layer *= 1. - feather;
  if (layer.a < .002) discard;
  float value = clamp(.085*diffuse*shadow.y,-.04,.04);
  if (part == HEAD) {
    if (attachment.x > .001) {
      layer.rgb = mix(layer.rgb,expression()*layer.a,attachment.x);
    }
    value -= shade(UPDO,vec2(1.5+hairShift.x,3.),4.) * .19;
    value -= shade(STRANDS,vec2(1.+hairShift.y,1.5),2.6) * .16;
  } else if (part == BODY) {
    // The torso was lifted relative to the head. Trace the light from the
    // fitted receiver so both shadow widths meet the moving jaw.
    value -= shade(HEAD,vec2(3.,shadow.x+9.+3.*lips.x),5.1) * .24;
    value -= shade(HEAD,vec2(1.,shadow.x+2.),3.3) * .16;
  }
  color = vec4(layer.rgb * (1. + value),layer.a);
  if (debugLayer == 1) color.rgb = (material.rgb + material.w)*layer.a;
  if (debugLayer == 2) color.rgb = tissue.rgb*layer.a;
  if (debugLayer == 4) {
    color.rgb *= .63;
    if (area < .5 || area > 2.) color.rgb = vec3(1.,.62,0.) * layer.a;
    if (area <= 0.) color.rgb = vec3(1.,.04,.08) * layer.a;
  }
  if (debugLayer == 3) color.rgb = (normalAt(point)*.5+.5)*layer.a;
}`;
