import * as T from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { junctionAt } from './timeline';

export function buildJunction(canvas: HTMLCanvasElement) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  const scene = new T.Scene();
  scene.background = new T.Color(0x142e44);
  const camera = new T.OrthographicCamera(-30, 30, 20, -20, .1, 180);
  const light = new T.DirectionalLight(0xffedd4, 2.25);
  light.position.set(-20, 40, 15);
  scene.add(light, new T.HemisphereLight(0xe3f5ff, 0x779ac0, 1.75));
  const surface = new T.MeshLambertMaterial({ vertexColors: true });
  const pieces: T.BufferGeometry[] = [];
  // Bake each rigid object into one draw call.
  function part(geo: T.BufferGeometry, color: number, x: number, y: number, z: number, yaw = 0) {
    geo.rotateY(yaw).translate(x, y, z);
    const c = new T.Color(color);
    const colors = new Float32Array(geo.attributes.position.count * 3);
    for (let i = 0; i < colors.length; i += 3) c.toArray(colors, i);
    geo.setAttribute('color', new T.BufferAttribute(colors, 3));
    pieces.push(geo);
  }
  function box(c: number, x: number, y: number, z: number, w: number, h: number, d: number, yaw = 0) {
    part(new T.BoxGeometry(w, h, d), c, x, y, z, yaw);
  }
  function bake(parent: T.Object3D) {
    const mesh = new T.Mesh(mergeGeometries(pieces), surface);
    pieces.splice(0).forEach(g => g.dispose());
    parent.add(mesh);
    return mesh;
  }
  const dark = 0x101f32, white = 0xeef7ff, glass = 0x21435b;
  box(0x334759, 0, -.25, 0, 130, .5, 130);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    box(0x8095a3, sx*30, .09, sz*30, 49, .18, 49);
    box(0x376f67, sx*31, .18, sz*31, 47, .12, 47);
    for (let i = 0; i < 10; i++) {
      const x = sx*(i%2 ? 8.5 : 11 + i*3.6), z = sz*(i%2 ? 9 + i*3.6 : 8.5);
      box(0x214c47,x,.25,z,2.6,.06,2.6);
      box(0x644b38,x,1,z,.35,1.6,.35);
      part(new T.CylinderGeometry(.62,1.55,2.6,8),i%3 ? 0x209576 : 0x58b27b,x,2.55,z);
    }
    for (let i=0;i<4;i++) for(let j=0;j<4;j++) {
      const x = sx*(16+i*10), z = sz*(16+j*10);
      const h = sz > 0 && j === 0 ? 2.2 : 4 + (i*11+j*3+sx+sz+2)%8;
      box(0x22475a,x+.8,.26,z-.6,8.5,.1,8.5);
      box(0x456680,x,h/2,z,8,h,8);
      box(0xaac2cf,x,h,z,8.3,.35,8.3);
      box(0x567789,x+1,h+.48,z,3,.65,2);
      for(let floor=1; floor<h-.3; floor+=1.65) for(let k=-3;k<=3;k+=1.5) {
        const pane = (k+i+j)%3 === 0 ? 0xffdb91 : 0x183950;
        box(pane,x+k,floor,z+4,1,.75,.05);
        box(pane,x+4,floor,z+k,.05,.75,1);
      }
      if (sx===-1 && sz===-1 && i===0 && j===0) {
        box(white,x,h+.3,z,5,.35,5);
        box(0xf1394f,x,h+.51,z,1,.1,3.6);
        box(0xf1394f,x,h+.52,z,3.6,.1,1);
      }
    }
  }
  bake(scene);
  const signals = Array.from({length:4}, (_,i) => {
    const arm = new T.Group();
    arm.rotation.y = -i*Math.PI/2;
    scene.add(arm);
    for (const side of [-1,1]) {
      box(0xffc45e,side*.13,.02,30,.08,.025,48);
      box(white,side*5.24,.02,30,.11,.025,48);
      for(let z=9;z<46;z+=3) box(0x9eafbf,side*3.15,.02,z,.09,.02,1.55);
    }
    for(let k=-5;k<=5;k++) box(white,k*.91,.025,5.95,.45,.025,1.25);
    box(white,-2.65,.03,7,5,.03,.19);
    box(dark,-5.8,2,6.7,.22,4,.22);
    box(dark,-5.8,4,6.7,1.45,.2,.22);
    bake(arm);
    const head = new T.Group();
    head.position.set(-5.8,4.2,6.7);
    arm.add(head);
    box(0xeab34e,0,0,0,3.15,1.75,.38);
    box(dark,0,0,.12,3,1.6,.38);
    bake(head);
    return Array.from({length:3}, (_,k) => {
      const lamp = new T.Mesh(new T.CircleGeometry(.54,32),new T.MeshBasicMaterial());
      lamp.position.set((k-1)*.87,0,.33);
      head.add(lamp);
      return lamp;
    });
  });
  function vehicle(color: number, ambulance=false) {
    const group = new T.Group();
    scene.add(group);
    const length = ambulance ? 4.4 : 3.45;
    box(0x1e3040,0,.065,0,2.05,.035,length+.16);
    box(color,0,.77,0,1.83,.78,length);
    box(glass,0,1.33,.06,1.67,.52,length-.97);
    box(color,0,1.65,.12,1.62,.15,length-1.35);
    for(const side of [-1,1]) {
      box(0xfff6cb,side*.59,.77,-length/2,.48,.24,.08);
      box(0xff384a,side*.64,.8,length/2,.42,.28,.08);
      box(color,side*.83,1.34,.05,.09,.55,.14);
      for (const end of [-1,1]) {
        const wheel = new T.CylinderGeometry(.36,.36,.24,16).rotateZ(Math.PI/2);
        part(wheel,dark,side*.88,.43,end*(length/2-.66));
      }
    }
    if(ambulance) {
      box(white,0,1.52,.76,1.95,1.78,2.98);
      box(0xf34643,0,1.02,.76,2,.24,3.02);
      for(const s of [-1,1]) {
        box(0xef2439,s*.98,1.78,.75,.04,.28,1.05);
        box(0xef2439,s*.98,1.78,.75,.04,1.05,.28);
      }
      box(0xef2439,0,2.43,.84,1.4,.06,.45);
      box(0xef2439,0,2.44,.84,.45,.06,1.4);
      box(dark,0,2.46,-.48,1.85,.13,.42);
    }
    bake(group);
    return group;
  }
  const ambulance = vehicle(white,true);
  const beacons = [0xff254e,0x0088ff].map((color,i)=>{
    const lamp = new T.Mesh(new T.BoxGeometry(.82,.22,.4),new T.MeshBasicMaterial({color}));
    lamp.position.set(i-.5,2.6,-.48);
    ambulance.add(lamp);
    return lamp;
  });
  const cars = [0xffae30,0x28b8c9].map(c=>vehicle(c));
  for(let i=1;i<4;i++) for(let k=0;k<4;k++) {
    const car=vehicle([0x709bf7,0xe56755,0xb4d3e8,0x997cd3][(k+i)%4]);
    car.rotation.y=-i*Math.PI/2;
    car.position.set(k%2 ? -4.12 : -1.65,0,9.4+Math.floor(k/2)*4.6+(i===3?4:0)).applyAxisAngle(new T.Vector3(0,1,0),car.rotation.y);
  }
  const crossing=vehicle(0xf6d784);
  crossing.rotation.y=Math.PI/2;
  const lane = new T.Group();
  scene.add(lane);
  const strip = new T.Mesh(new T.PlaneGeometry(2.48,60),new T.MeshBasicMaterial({color:0x00ffa6,transparent:true,opacity:.27,depthWrite:false}));
  strip.rotation.x=-Math.PI/2;
  strip.position.set(-1.65,.046,6);
  lane.add(strip);
  for(const side of [-1,1]) box(0x37ffc0,-1.65+side*1.24,.05,6,.08,.025,60);
  bake(lane);
  for(let z=-20;z<35;z+=4) for(const s of [-1,1]) box(0x72ffce,-1.65+s*.36,.06,z,.9,.03,.2,-s*.51);
  const arrows=bake(lane);
  let dirty = true;
  let lastDraw = -1;
  function resize() {
    dirty = true;
    const w=canvas.clientWidth, h=canvas.clientHeight;
    if(!w || !h) return;
    renderer.setSize(w,h,false);
    camera.top=Math.max(18,16*h/w);
    camera.bottom=-camera.top;
    camera.right=camera.top*w/h;
    camera.left=-camera.right;
    camera.updateProjectionMatrix();
  }
  resize();
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  return {
    draw(t:number) {
      if (!dirty && lastDraw === t) return;
      dirty = false;
      lastDraw = t;
      const state=junctionAt(t);
      const focus=Math.max(-5,Math.min(19,state.z*.5));
      camera.zoom = 1 / (1 + Math.max(0, state.z-16)*.027);
      camera.updateProjectionMatrix();
      camera.position.set(21,39,31+focus);
      camera.lookAt(0,0,focus);
      ambulance.position.set(-1.65,0,state.z);
      crossing.position.set(9-6*t,0,1.65);
      cars.forEach((car, i) => {
        car.position.set(-1.65, 0, state.carZ[i]);
      });
      lane.visible=state.priority;
      arrows.position.z=-(t*3%4);
      strip.material.opacity = state.carsClear ? .32 : .15;
      beacons.forEach((b,i)=>b.material.color.set(Math.sin(t*12+i*Math.PI)>0 ? (i ? 0x008aff:0xff1639) : 0xdceeff));
      signals.forEach(([left,center,right],i)=>{
        const head=left.parent!;
        head.quaternion.copy(head.parent!.quaternion).invert().multiply(camera.quaternion);
        const signal=state.signals[i];
        left.visible=right.visible=signal.blue;
        center.visible=!signal.blue;
        const color=signal.lamp==='green'?0x00ff84:signal.lamp==='amber'?0xffc027:0xff3048;
        left.material.color.set(color);
        center.material.color.set(color);
        right.material.color.set(0x278aff);
      });
      renderer.render(scene,camera);
    },
    dispose() {
      observer.disconnect();
      scene.traverse(obj=>{
        if(obj instanceof T.Mesh) {
          obj.geometry.dispose();
          obj.material.dispose();
        }
      });
      renderer.dispose();
    }
  };
}
