// Remakes public/vendor/ after an upgrade of three.js or supabase-js: npm run vendor
import { build } from 'esbuild';
const make = (contents, outfile) => build({ stdin: { contents, resolveDir: '.' }, bundle: true, minify: true, format: 'esm', target: 'es2021', legalComments: 'inline', outfile });
await make(`export { ACESFilmicToneMapping, AmbientLight, Box3, Color, DirectionalLight, Group, HemisphereLight, Mesh, CircleGeometry, PCFSoftShadowMap, PerspectiveCamera, Scene, ShadowMaterial, SRGBColorSpace, Vector3, WebGLRenderer } from 'three';
export { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
export { OrbitControls } from 'three/addons/controls/OrbitControls.js';`, 'public/vendor/three.js');
await make(`export { createClient } from '@supabase/supabase-js';`, 'public/vendor/supabase.js');
