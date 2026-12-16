'use client';

import { ContactShadows } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { useMemo, useRef, useState, type ReactNode } from 'react';
import * as THREE from 'three';
import { Bob, Glide, Spin, Sway } from './motion';
import { clay } from './palette';
import type { SceneName } from './scene-meta';
import {
  Block,
  Building,
  ChatScreen,
  Coin,
  CoinStack,
  CompoundHouse,
  Drum,
  Envelope,
  Float,
  Ground,
  GroundPath,
  NoteBundle,
  Palm,
  PayScreen,
  Phone,
  Sheet,
  Tick,
  Vault,
} from './primitives';

/**
 * The named 3D illustrations of the site (M17 plan 3.2). Each is drawn twice from the same code:
 * live in the browser (every scene, ADR-021 as amended 2026-12-16), and as a still that
 * scripts/render-stills.mjs photographs at build time. `live` is false for a still: everything is
 * drawn in its final, most telling pose, and nothing moves. The movement wrappers (motion.tsx) are
 * plain groups in a still, so the photographs are unchanged.
 */

type Vec3 = readonly [number, number, number];

export interface SceneDrawing {
  /** Camera position, the point it looks at, and its vertical field of view in degrees. */
  readonly camera: { readonly position: Vec3; readonly target: Vec3; readonly fov: number };
  readonly render: (live: boolean) => ReactNode;
  /** Small object scenes sit on a soft shadow instead of a slab. */
  readonly floor?: 'shadow' | 'none';
}

/* ----- The hero: rent arriving, unit by unit, and going straight to the owner -------------------- */

const BUILDING_AT: Vec3 = [0.3, 0, -0.7];
const BAYS = 4;
const SIDE_BAYS = 3;
const WIDTH = BAYS * 0.9 + 0.3;
const DEPTH = 2.7;

/** Where a front window's glass is, in the scene. */
function windowAt(floor: number, bay: number): THREE.Vector3 {
  return new THREE.Vector3(
    BUILDING_AT[0] - WIDTH / 2 + 0.6 + bay * 0.9,
    1.12 + floor * 0.88 + 0.48,
    BUILDING_AT[2] + DEPTH / 2 + 0.08,
  );
}

const index = (floor: number, bay: number) => floor * (BAYS + SIDE_BAYS) + bay;

/** Units paid at the start, and the ones whose rent arrives while the visitor watches. Some stay dark: arrears are real. */
const PAID_BEFORE = new Set([
  index(0, 0),
  index(0, 1),
  index(1, 0),
  index(1, 3),
  index(2, 2),
  index(0, 4),
  index(0, 6),
  index(1, 5),
  index(2, 4),
]);
const ARRIVING: readonly { floor: number; bay: number }[] = [
  { floor: 2, bay: 1 },
  { floor: 1, bay: 2 },
  { floor: 0, bay: 3 },
  { floor: 2, bay: 3 },
];

const PHONE_AT: Vec3 = [-2.75, 0.95, 2.1];
const VAULT_AT: Vec3 = [3.7, 0, -0.15];
const PATH_FROM: Vec3 = [
  BUILDING_AT[0] + WIDTH / 2 + 0.12,
  0.03,
  BUILDING_AT[2] + DEPTH / 2 - 0.35,
];
const PATH_TO: Vec3 = [VAULT_AT[0] - 0.35, 0.03, VAULT_AT[2] + 0.45];

const START = 0.7;
const GAP = 1.35;
const FLY = 1.0;
const GLIDE = 0.8;
/** The last coin lands, the lit windows hold for a moment, then a new month begins. */
const HOLD = 3.2;
const CYCLE = START + (ARRIVING.length - 1) * GAP + FLY + GLIDE + HOLD;

function arc(to: THREE.Vector3): THREE.QuadraticBezierCurve3 {
  const from = new THREE.Vector3(PHONE_AT[0] + 0.1, PHONE_AT[1] + 0.9, PHONE_AT[2]);
  const mid = from
    .clone()
    .lerp(to, 0.5)
    .add(new THREE.Vector3(0, 2.4, 0.6));
  return new THREE.QuadraticBezierCurve3(from, mid, to);
}

const ease = (t: number) => 1 - (1 - t) ** 3;

/** Small gold beads along a coin's flight, so a still shows where the money went. */
function Trail({
  curve,
  until,
}: {
  readonly curve: THREE.QuadraticBezierCurve3;
  readonly until: number;
}) {
  const beads = 12;
  return (
    <group>
      {Array.from({ length: beads }, (_, i) => {
        const t = (i / beads) * until;
        const p = curve.getPoint(t);
        return (
          <mesh key={i} position={p.toArray()}>
            <sphereGeometry args={[0.025 + (i / beads) * 0.035, 12, 8]} />
            <meshStandardMaterial color={clay.gold} roughness={0.5} />
          </mesh>
        );
      })}
    </group>
  );
}

function HeroCity({ live }: { readonly live: boolean }) {
  const curves = useMemo(() => ARRIVING.map(({ floor, bay }) => arc(windowAt(floor, bay))), []);
  const glide = useMemo(
    () =>
      new THREE.LineCurve3(
        new THREE.Vector3(...PATH_FROM).setY(0.22),
        new THREE.Vector3(...PATH_TO).setY(0.22),
      ),
    [],
  );
  const flying = useRef<(THREE.Group | null)[]>([]);
  const gliding = useRef<(THREE.Group | null)[]>([]);
  const [arrived, setArrived] = useState(live ? 0 : ARRIVING.length);

  useFrame(({ clock }) => {
    if (!live) return;
    // Rent arrives for the month, unit by unit, and then the next month begins (ADR-021, amended
    // 2026-12-16: the scene keeps moving while it is on screen).
    const t = clock.elapsedTime % CYCLE;
    let count = 0;
    ARRIVING.forEach((_, i) => {
      const begin = START + i * GAP;
      const f = (t - begin) / FLY;
      const g = (t - begin - FLY) / GLIDE;
      const coin = flying.current[i];
      if (coin) {
        coin.visible = f > 0 && f < 1;
        if (coin.visible) {
          coin.position.copy(curves[i]!.getPoint(ease(f)));
          coin.rotation.y = f * Math.PI * 3;
        }
      }
      const small = gliding.current[i];
      if (small) {
        small.visible = g > 0 && g < 1;
        if (small.visible) small.position.copy(glide.getPoint(ease(g)));
      }
      if (f >= 1) count += 1;
    });
    if (count !== arrived) setArrived(count);
  });

  const litNow = new Set(PAID_BEFORE);
  ARRIVING.slice(0, arrived).forEach(({ floor, bay }) => litNow.add(index(floor, bay)));
  const lit = (i: number) => (litNow.has(i) ? 1 : 0);

  return (
    <group>
      <Ground size={[9.4, 0.45, 7.4]} />
      {/* the street in front */}
      <Block size={[9.4, 0.03, 1.25]} position={[0, 0.015, 2.85]} color={clay.road} radius={0.01} />
      {Array.from({ length: 7 }, (_, i) => (
        <Block
          key={i}
          size={[0.55, 0.035, 0.07]}
          position={[-3.9 + i * 1.3, 0.02, 2.85]}
          color={clay.paper}
          radius={0.01}
        />
      ))}
      {/* pavement edge */}
      <Block
        size={[9.4, 0.08, 0.16]}
        position={[0, 0.04, 2.15]}
        color={clay.concreteShade}
        radius={0.02}
      />

      <Building position={BUILDING_AT} floors={3} bays={BAYS} lit={lit} />

      <Palm position={[-3.65, 0, -2.4]} height={2.6} lean={0.1} />
      <Palm position={[-1.85, 0, 1.45]} height={1.7} lean={-0.12} />
      <Palm position={[4.1, 0, -2.85]} height={2.3} lean={-0.08} />

      {/* A tenant's phone at the kerb, paying */}
      <Float active={live} amplitude={0.05} speed={1.4}>
        <Phone position={PHONE_AT} rotation={[-0.08, 0.55, 0.04]} scale={0.95}>
          <PayScreen />
        </Phone>
      </Float>

      {/* The owner's own account: rent goes straight there, through nothing else */}
      <GroundPath from={PATH_FROM} to={PATH_TO} dashes={7} />
      <Vault position={VAULT_AT} rotation={[0, 0.45, 0]} scale={0.8} doorOpen={0.15} />
      <CoinStack
        count={live ? 3 + arrived : 7}
        position={[VAULT_AT[0] + 0.15, 0, VAULT_AT[2] + 1.05]}
      />

      {live ? (
        ARRIVING.map((_, i) => (
          <group key={i}>
            <group
              ref={(g) => {
                flying.current[i] = g;
              }}
              visible={false}
            >
              <Coin rotation={[Math.PI / 2, 0, 0]} scale={1.3} />
            </group>
            <group
              ref={(g) => {
                gliding.current[i] = g;
              }}
              visible={false}
            >
              <Coin rotation={[0, 0, Math.PI / 2]} scale={0.9} />
            </group>
          </group>
        ))
      ) : (
        <>
          <Trail curve={curves[0]!} until={0.82} />
          <Coin
            position={curves[0]!.getPoint(0.82).toArray()}
            rotation={[Math.PI / 2, 0.5, 0.2]}
            scale={1.3}
          />
          <Coin
            position={glide.getPoint(0.5).toArray()}
            rotation={[0, 0, Math.PI / 2]}
            scale={0.9}
          />
        </>
      )}
    </group>
  );
}

/* ----- Small object scenes ---------------------------------------------------------------------- */

function MonthTile({
  position,
  rotation = [0, 0, 0],
  color,
  top,
}: {
  readonly position: Vec3;
  readonly rotation?: Vec3;
  readonly color: string;
  readonly top?: string;
}) {
  return (
    <group position={[...position]} rotation={[...rotation]}>
      <Block size={[0.62, 0.78, 0.12]} position={[0, 0.39, 0]} color={color} radius={0.06} />
      <Block
        size={[0.62, 0.16, 0.125]}
        position={[0, 0.7, 0]}
        color={top ?? clay.deep}
        radius={0.05}
      />
      <Block
        size={[0.3, 0.07, 0.01]}
        position={[0, 0.38, 0.065]}
        color={clay.white}
        radius={0.02}
      />
      {[-0.16, 0.16].map((x) => (
        <Drum key={x} radius={0.035} height={0.14} position={[x, 0.82, 0]} color={clay.sandDark} />
      ))}
    </group>
  );
}

/** A padlock that opens only with two keys. Live, the keys turn a little in their locks. */
function Padlock({ live }: { readonly live: boolean }) {
  return (
    <group>
      <mesh position={[0, 1.25, 0]} castShadow>
        <torusGeometry args={[0.48, 0.1, 16, 48, Math.PI]} />
        <meshStandardMaterial color={clay.concreteShade} roughness={0.55} />
      </mesh>
      {[-0.48, 0.48].map((x) => (
        <Drum
          key={x}
          radius={0.1}
          height={0.4}
          position={[x, 1.08, 0]}
          color={clay.concreteShade}
          roughness={0.55}
        />
      ))}
      <Block size={[1.5, 1.15, 0.55]} position={[0, 0.58, 0]} color={clay.deep} radius={0.16} />
      <Block size={[1.3, 0.95, 0.05]} position={[0, 0.58, 0.27]} color={clay.glow} radius={0.12} />
      {[-0.32, 0.32].map((x, i) => (
        <group key={x} position={[x, 0.55, 0.3]}>
          <Drum radius={0.09} height={0.04} rotation={[Math.PI / 2, 0, 0]} color={clay.ink} />
          {/* the key in it */}
          <group rotation={[0, 0, i === 0 ? 0.25 : -0.15]}>
            <Sway live={live} axis="z" amount={0.22} speed={1.3} phase={i * Math.PI}>
              <Drum
                radius={0.04}
                height={0.5}
                position={[0, 0, 0.25]}
                rotation={[Math.PI / 2, 0, 0]}
                color={i === 0 ? clay.mint : clay.gold}
              />
              <mesh position={[0, 0, 0.62]} castShadow>
                <torusGeometry args={[0.16, 0.06, 12, 32]} />
                <meshStandardMaterial
                  color={i === 0 ? clay.evergreen : clay.gold}
                  roughness={0.5}
                />
              </mesh>
            </Sway>
          </group>
        </group>
      ))}
    </group>
  );
}

function ReceiptBook({
  position,
  rotation = [0, 0, 0],
}: {
  readonly position: Vec3;
  readonly rotation?: Vec3;
}) {
  return (
    <group position={[...position]} rotation={[...rotation]}>
      <Block size={[0.9, 0.12, 1.2]} position={[0, 0.06, 0]} color={clay.evergreen} radius={0.04} />
      <Block
        size={[0.84, 0.04, 1.14]}
        position={[0.02, 0.14, 0]}
        color={clay.paper}
        radius={0.02}
      />
      {[0, 1, 2, 3].map((i) => (
        <Block
          key={i}
          size={[0.6 - (i % 2) * 0.2, 0.012, 0.05]}
          position={[-0.05 - (i % 2) * 0.1, 0.165, -0.35 + i * 0.18]}
          color={clay.concreteShade}
          radius={0.005}
        />
      ))}
    </group>
  );
}

function Fingerprint({
  position,
  scale = 1,
}: {
  readonly position: Vec3;
  readonly scale?: number;
}) {
  return (
    <group position={[...position]} scale={scale}>
      {[0.08, 0.14, 0.2, 0.26].map((r, i) => (
        <mesh key={r} rotation={[0, 0, 0.4 + i * 0.3]}>
          <torusGeometry args={[r, 0.014, 8, 48, Math.PI * (1.2 + (i % 2) * 0.4)]} />
          <meshStandardMaterial color={clay.evergreen} roughness={0.6} />
        </mesh>
      ))}
    </group>
  );
}

function TenantScreen() {
  return (
    <group>
      <Block size={[0.8, 0.86, 0.012]} position={[0, 0.42, 0]} color={clay.deep} radius={0.07} />
      <Block
        size={[0.3, 0.06, 0.01]}
        position={[-0.17, 0.72, 0.01]}
        color={clay.mint}
        radius={0.02}
      />
      <Block
        size={[0.56, 0.14, 0.01]}
        position={[-0.05, 0.54, 0.01]}
        color={clay.white}
        radius={0.03}
      />
      <Block size={[0.66, 0.05, 0.01]} position={[0, 0.3, 0.01]} color={clay.glow} radius={0.02} />
      <Block
        size={[0.5, 0.05, 0.01]}
        position={[-0.08, 0.3, 0.016]}
        color={clay.gold}
        radius={0.02}
      />
      <Block
        size={[0.62, 0.13, 0.02]}
        position={[0, 0.12, 0.012]}
        color={clay.gold}
        radius={0.05}
      />
      {[0, 1, 2].map((i) => (
        <group key={i} position={[0, -0.25 - i * 0.2, 0]}>
          <Block
            size={[0.12, 0.12, 0.01]}
            position={[-0.3, 0, 0]}
            color={[clay.mintSoft, clay.sand, '#E3EEF9'][i]!}
            radius={0.03}
          />
          <Block
            size={[0.44, 0.045, 0.01]}
            position={[0.03, 0.02, 0]}
            color={clay.concreteShade}
            radius={0.02}
          />
        </group>
      ))}
    </group>
  );
}

function Spreadsheet({
  position = [0, 0, 0],
  rotation = [0, 0, 0],
}: {
  readonly position?: Vec3;
  readonly rotation?: Vec3;
}) {
  return (
    <group position={[...position]} rotation={[...rotation]}>
      <Block size={[1.5, 1.1, 0.04]} color={clay.paper} radius={0.03} />
      <Block
        size={[1.5, 0.16, 0.045]}
        position={[0, 0.47, 0]}
        color={clay.evergreen}
        radius={0.03}
      />
      {Array.from({ length: 5 }, (_, r) =>
        Array.from({ length: 3 }, (_, c) => (
          <Block
            key={`${r}${c}`}
            size={[0.38, 0.1, 0.012]}
            position={[-0.47 + c * 0.47, 0.25 - r * 0.16, 0.025]}
            color={r === 1 && c === 2 ? clay.gold : clay.concrete}
            radius={0.01}
          />
        )),
      )}
    </group>
  );
}

function Bubble({
  position,
  color,
  w = 0.9,
  rotation = [0, 0, 0],
}: {
  readonly position: Vec3;
  readonly color: string;
  readonly w?: number;
  readonly rotation?: Vec3;
}) {
  return (
    <group position={[...position]} rotation={[...rotation]}>
      <Block size={[w, 0.42, 0.14]} color={color} radius={0.07} />
      <Block
        size={[w * 0.6, 0.05, 0.01]}
        position={[-w * 0.08, 0.06, 0.075]}
        color={clay.white}
        radius={0.02}
      />
      <Block
        size={[w * 0.4, 0.05, 0.01]}
        position={[-w * 0.18, -0.07, 0.075]}
        color={clay.white}
        radius={0.02}
      />
    </group>
  );
}

/* ----- The registry ----------------------------------------------------------------------------- */

export const drawings = {
  hero: {
    camera: { position: [10.4, 8.6, 12.6], target: [0.3, 1.35, 0.1], fov: 31 },
    render: (live) => <HeroCity live={live} />,
  },
  'problem-cash': {
    camera: { position: [3.6, 3.9, 6.0], target: [0.15, 0.55, -0.2], fov: 30 },
    floor: 'shadow',
    render: (live) => (
      <group>
        <NoteBundle position={[-0.1, 0, 0.1]} rotation={[0, 0.35, 0]} layers={7} />
        {/* three notes drifting away, and they keep drifting */}
        {(
          [
            {
              at: [0.95, 0.6, -0.15],
              turn: [0.35, 0.7, 0.25],
              size: [1.1, 0.03, 0.55],
              color: '#6DBB98',
            },
            {
              at: [1.35, 1.05, -0.55],
              turn: [0.7, 0.3, -0.25],
              size: [1.0, 0.03, 0.5],
              color: '#5FAE8C',
            },
            {
              at: [1.6, 1.45, -0.95],
              turn: [0.25, 1.0, 0.5],
              size: [0.9, 0.03, 0.45],
              color: '#6DBB98',
            },
          ] as const
        ).map((note, i) => (
          <group key={i} position={[...note.at]}>
            <Bob live={live} amplitude={0.07} speed={1.1} phase={i * 1.3}>
              <Sway live={live} axis="z" amount={0.14} speed={1.4} phase={i * 0.9}>
                <Block size={note.size} rotation={note.turn} color={note.color} radius={0.012} />
              </Sway>
            </Bob>
          </group>
        ))}
        <ReceiptBook position={[-1.25, 0, 0.55]} rotation={[0, -0.4, 0]} />
      </group>
    ),
  },
  'problem-advance': {
    camera: { position: [3.4, 2.8, 5.2], target: [0.45, 0.45, -0.2], fov: 32 },
    floor: 'shadow',
    render: (live) => (
      <group>
        <CoinStack count={14} position={[-1.35, 0, 0.4]} />
        {/* the months rise and fall in turn, and none of them says which is paid */}
        {Array.from({ length: 6 }, (_, i) => (
          <Bob key={i} live={live} amplitude={0.05} speed={1.8} phase={-i * 0.7}>
            <MonthTile
              position={[-0.55 + i * 0.5, 0, -0.05 - i * 0.22]}
              rotation={[0, -0.35, 0]}
              color={clay.concrete}
              top={clay.concreteShade}
            />
          </Bob>
        ))}
      </group>
    ),
  },
  'problem-notice': {
    camera: { position: [3.4, 2.9, 5.8], target: [0, 0.95, 0], fov: 32 },
    floor: 'shadow',
    render: (live) => (
      <group>
        <Block
          size={[2.2, 0.16, 1.2]}
          position={[0, 0.08, 0.2]}
          color={clay.concreteShade}
          radius={0.04}
        />
        <Block
          size={[1.5, 2.3, 0.18]}
          position={[0, 1.31, -0.35]}
          color={clay.sand}
          radius={0.05}
        />
        <Block size={[0.9, 1.9, 0.1]} position={[0, 1.13, -0.24]} color={clay.deep} radius={0.04} />
        <Drum
          radius={0.05}
          height={0.1}
          position={[0.3, 1.1, -0.17]}
          rotation={[Math.PI / 2, 0, 0]}
          color={clay.gold}
        />
        {/* the envelope stirs on the step, unopened */}
        <group position={[0.2, 0.2, 0.45]}>
          <Bob live={live} amplitude={0.025} speed={1.3}>
            <Sway live={live} axis="y" amount={0.12} speed={0.7}>
              <Envelope rotation={[-Math.PI / 2, 0, 0.35]} scale={0.6} />
            </Sway>
          </Bob>
        </group>
      </group>
    ),
  },
  'step-register': {
    camera: { position: [7.2, 6.4, 8.8], target: [0.1, 1.35, -0.5], fov: 32 },
    floor: 'shadow',
    render: (live) => (
      <group>
        <CompoundHouse position={[-0.6, 0, 0.6]} lit={(i) => (i % 2 === 0 ? 1 : 0)} />
        <Building
          position={[2.0, 0, -1.6]}
          floors={3}
          bays={2}
          shops={false}
          built={0.67}
          lit={(i) => (i % 3 === 0 ? 1 : 0)}
        />
        {/* the top floor being lowered into place */}
        <Bob live={live} amplitude={0.22} speed={0.9}>
          <Block
            size={[2.18, 0.82, 2.7]}
            position={[2.0, 3.9, -1.6]}
            color={clay.sand}
            radius={0.04}
          />
        </Bob>
        <group position={[-2.5, 1.4, -1.0]}>
          <Bob live={live} amplitude={0.06} speed={1.1} phase={1}>
            <Spreadsheet rotation={[-0.15, 0.6, 0.05]} />
          </Bob>
        </group>
      </group>
    ),
  },
  'step-pay': {
    camera: { position: [4.6, 3.8, 7.2], target: [0.35, 1.3, -0.4], fov: 32 },
    floor: 'shadow',
    render: (live) => (
      <group>
        <Float active={live} amplitude={0.05} speed={1.4}>
          <Phone position={[-0.9, 1.05, 0.5]} rotation={[-0.1, 0.45, 0.03]}>
            <PayScreen />
          </Phone>
        </Float>
        <Building
          position={[1.5, 0, -1.2]}
          floors={2}
          bays={2}
          shops={false}
          lit={(i) => (i === 1 || i === 5 ? 1 : 0)}
        />
        {/* coins on their way from the phone, spinning */}
        {(
          [
            { at: [-0.2, 2.35, 0.1], turn: [Math.PI / 2, 0.4, 0.3] },
            { at: [0.45, 2.75, -0.35], turn: [Math.PI / 2.3, 0.1, -0.2] },
            { at: [1.05, 2.6, -0.75], turn: [Math.PI / 2, -0.3, 0.1] },
          ] as const
        ).map((coin, i) => (
          <group key={i} position={[...coin.at]}>
            <Bob live={live} amplitude={0.08} speed={1.6} phase={i * 1.1}>
              <Spin live={live} speed={2.2 + i * 0.4}>
                <Coin rotation={coin.turn} />
              </Spin>
            </Bob>
          </group>
        ))}
      </group>
    ),
  },
  'step-receipt': {
    camera: { position: [3.0, 2.6, 5.0], target: [0.1, 1.0, 0], fov: 32 },
    floor: 'shadow',
    render: (live) => (
      <group>
        <Phone position={[-0.6, 1.05, 0.4]} rotation={[-0.08, 0.4, 0.02]}>
          <ChatScreen />
        </Phone>
        <Bob live={live} amplitude={0.07} speed={1.2}>
          <Sheet
            size={[1.0, 1.3]}
            position={[0.95, 1.4, -0.4]}
            rotation={[0.05, -0.3, 0.1]}
            lines={5}
          />
        </Bob>
        <group position={[1.35, 0.85, -0.05]}>
          <Bob live={live} amplitude={0.05} speed={1.2} phase={1.4}>
            <Sway live={live} axis="y" amount={0.35} speed={1}>
              <Tick scale={0.8} rotation={[0, -0.3, 0]} />
            </Sway>
          </Bob>
        </group>
      </group>
    ),
  },
  'paid-until': {
    camera: { position: [2.4, 3.6, 6.6], target: [0.3, 0.35, -0.3], fov: 32 },
    floor: 'shadow',
    render: (live) => (
      <group>
        <CoinStack count={10} position={[-1.65, 0, 0.55]} />
        {Array.from({ length: 6 }, (_, i) => {
          const x = -0.9 + i * 0.62;
          const z = 0.2 - i * 0.18;
          if (i < 2)
            return (
              <MonthTile
                key={i}
                position={[x, 0.07, z + 0.35]}
                rotation={[-Math.PI / 2 + 0.02, -0.3, 0]}
                color={clay.mintSoft}
                top={clay.mint}
              />
            );
          const tile = (
            <MonthTile
              position={[x, 0, z]}
              rotation={[0, -0.3, 0]}
              color={i === 2 ? clay.white : clay.evergreen}
              top={i === 2 ? clay.gold : clay.deep}
            />
          );
          // The current month lifts a little: this is the one the rent has paid up to.
          return i === 2 ? (
            <Bob key={i} live={live} amplitude={0.07} speed={1.6}>
              {tile}
            </Bob>
          ) : (
            <group key={i}>{tile}</group>
          );
        })}
      </group>
    ),
  },
  'cash-control': {
    camera: { position: [3.0, 2.8, 5.4], target: [0.05, 0.65, 0.1], fov: 32 },
    floor: 'shadow',
    render: (live) => (
      <group>
        <Padlock live={live} />
        <NoteBundle position={[1.45, 0, 0.5]} rotation={[0, -0.6, 0]} layers={5} />
        <ReceiptBook position={[-1.5, 0, 0.55]} rotation={[0, 0.5, 0]} />
      </group>
    ),
  },
  notice: {
    camera: { position: [3.2, 2.9, 5.6], target: [0.35, 0.85, 0.1], fov: 32 },
    floor: 'shadow',
    render: (live) => (
      <group>
        <group position={[-0.3, 1.0, -0.2]}>
          <Sway live={live} axis="y" amount={0.1} speed={0.6}>
            <Sheet size={[1.4, 1.85]} rotation={[-0.08, 0.35, 0]} lines={7} accent={clay.deep}>
              <Drum
                radius={0.17}
                height={0.05}
                position={[0.4, -0.62, 0.04]}
                rotation={[Math.PI / 2, 0, 0]}
                color={clay.gold}
              />
              <Fingerprint position={[-0.38, -0.6, 0.03]} scale={0.9} />
            </Sheet>
          </Sway>
        </group>
        <Phone position={[1.1, 0.07, 0.75]} rotation={[-Math.PI / 2, 0, -0.45]} scale={0.7}>
          <group position={[0, 0.1, 0.02]}>
            <Bob live={live} amplitude={0.04} speed={2}>
              <Tick scale={0.9} rotation={[0, 0, 0]} />
            </Bob>
          </group>
        </Phone>
      </group>
    ),
  },
  inbox: {
    camera: { position: [2.4, 2.2, 5.2], target: [0.1, 1.1, 0], fov: 32 },
    floor: 'shadow',
    render: (live) => (
      <group>
        <Phone position={[0, 1.05, 0]} rotation={[-0.06, 0.2, 0]}>
          <ChatScreen />
        </Phone>
        {/* every channel drifts round the one record */}
        <Bob live={live} amplitude={0.08} speed={1.1}>
          <Bubble position={[-1.35, 1.75, -0.3]} rotation={[0, 0.4, 0.06]} color="#25A35A" />
        </Bob>
        <Bob live={live} amplitude={0.08} speed={1.1} phase={2}>
          <Bubble
            position={[1.35, 1.95, -0.4]}
            rotation={[0, -0.3, -0.05]}
            color={clay.glow}
            w={0.75}
          />
        </Bob>
        <group position={[1.3, 0.75, 0.2]}>
          <Bob live={live} amplitude={0.06} speed={1.1} phase={4}>
            <Sway live={live} axis="z" amount={0.1} speed={0.9}>
              <Envelope rotation={[0, -0.4, 0.08]} scale={0.5} sealColor={clay.evergreen} />
            </Sway>
          </Bob>
        </group>
      </group>
    ),
  },
  tenant: {
    camera: { position: [2.2, 2.0, 5.0], target: [0.1, 1.05, 0], fov: 32 },
    floor: 'shadow',
    render: (live) => (
      <group>
        <Float active={live} amplitude={0.04} speed={1.2}>
          <Phone position={[-0.2, 1.05, 0.2]} rotation={[-0.06, 0.32, 0.02]}>
            <TenantScreen />
          </Phone>
        </Float>
        <Bob live={live} amplitude={0.06} speed={1.2} phase={1.5}>
          <Sheet
            size={[0.9, 1.15]}
            position={[1.15, 0.9, -0.35]}
            rotation={[0.02, -0.35, 0.12]}
            lines={4}
          />
        </Bob>
        <group position={[1.3, 1.75, -0.2]}>
          <Bob live={live} amplitude={0.05} speed={1.2} phase={3}>
            <Sway live={live} axis="y" amount={0.35} speed={1}>
              <Tick scale={0.6} rotation={[0, -0.3, 0]} />
            </Sway>
          </Bob>
        </group>
      </group>
    ),
  },
  vault: {
    camera: { position: [3.0, 3.1, 6.0], target: [-0.35, 0.45, 0.4], fov: 30 },
    floor: 'shadow',
    render: (live) => (
      <group>
        <GroundPath from={[-2.4, 0.02, 1.7]} to={[-0.15, 0.02, 1.0]} dashes={6} />
        {/* coins rolling along the path, straight into the owner's safe */}
        {(
          [
            { at: 0.244, rest: [-1.85, 0.22, 1.53] },
            { at: 0.644, rest: [-0.95, 0.22, 1.25] },
          ] as const
        ).map((coin) => (
          <Glide
            key={coin.at}
            live={live}
            from={[-2.4, 0.22, 1.7]}
            to={[-0.15, 0.22, 1.0]}
            at={coin.at}
            rest={coin.rest}
            period={4.5}
          >
            <group rotation={[0, 1.15, Math.PI / 2]} scale={1.15}>
              <Spin live={live} speed={-5}>
                <Coin rotation={[0, 0, 0]} />
              </Spin>
            </group>
          </Glide>
        ))}
        <Vault position={[0.55, 0, -0.1]} rotation={[0, 0.5, 0]} scale={1} doorOpen={0.35} />
      </group>
    ),
  },
} satisfies Record<SceneName, SceneDrawing>;

/**
 * A soft shadow under the small object scenes, instead of a slab. Live, it is drawn a few times
 * and then held: redrawn every frame it would cost three extra passes per scene, and the objects
 * only bob a few centimetres above it.
 */
export function SceneFloor({ live = false }: { readonly live?: boolean }) {
  return (
    <ContactShadows
      position={[0, 0, 0]}
      scale={9}
      blur={2.6}
      far={3}
      opacity={0.42}
      resolution={live ? 256 : 512}
      frames={live ? 3 : Infinity}
      color={clay.deep}
    />
  );
}
