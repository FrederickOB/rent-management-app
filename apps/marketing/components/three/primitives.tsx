'use client';

import { RoundedBox } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { useMemo, useRef, type ReactNode } from 'react';
import * as THREE from 'three';
import { clay } from './palette';

/**
 * The building blocks of every 3D illustration (M17 plan 5.2): plain geometry, a clay material,
 * no downloaded models and no text. A scene composes these; nothing here knows which scene it is in.
 */

type Vec3 = readonly [number, number, number];

interface ClayProps {
  readonly color: string;
  readonly roughness?: number;
  readonly metalness?: number;
  readonly emissive?: string;
  readonly emissiveIntensity?: number;
}

/** The one material: matte, warm, slightly soft, like painted plaster or modelling clay. */
export function Clay({
  color,
  roughness = 0.82,
  metalness = 0,
  emissive,
  emissiveIntensity = 0,
}: ClayProps) {
  return (
    <meshStandardMaterial
      color={color}
      roughness={roughness}
      metalness={metalness}
      emissive={emissive ?? '#000000'}
      emissiveIntensity={emissiveIntensity}
    />
  );
}

interface BlockProps {
  readonly size: Vec3;
  readonly position?: Vec3;
  readonly rotation?: Vec3;
  readonly color: string;
  readonly radius?: number;
  readonly emissive?: string;
  readonly emissiveIntensity?: number;
  readonly roughness?: number;
}

/** A box with softened edges: walls, slabs, cards, screens. */
export function Block({
  size,
  position = [0, 0, 0],
  rotation = [0, 0, 0],
  color,
  radius = 0.04,
  emissive,
  emissiveIntensity,
  roughness,
}: BlockProps) {
  const smallest = Math.min(...size);
  const r = Math.min(radius, smallest / 2 - 0.001);
  return (
    <RoundedBox
      args={[size[0], size[1], size[2]]}
      radius={Math.max(r, 0.001)}
      smoothness={3}
      position={[...position]}
      rotation={[...rotation]}
      castShadow
      receiveShadow
    >
      <Clay
        color={color}
        emissive={emissive}
        emissiveIntensity={emissiveIntensity}
        roughness={roughness}
      />
    </RoundedBox>
  );
}

/** A cylinder: tanks, coins, seals, pillars. */
export function Drum({
  radius,
  height,
  position = [0, 0, 0],
  rotation = [0, 0, 0],
  color,
  segments = 40,
  roughness,
}: {
  readonly radius: number;
  readonly height: number;
  readonly position?: Vec3;
  readonly rotation?: Vec3;
  readonly color: string;
  readonly segments?: number;
  readonly roughness?: number;
}) {
  return (
    <mesh position={[...position]} rotation={[...rotation]} castShadow receiveShadow>
      <cylinderGeometry args={[radius, radius, height, segments]} />
      <Clay color={color} roughness={roughness} />
    </mesh>
  );
}

/** The ground every scene stands on: a thick rounded slab of pale concrete. */
export function Ground({
  size = [9, 0.4, 7],
  color = clay.concrete,
}: {
  readonly size?: Vec3;
  readonly color?: string;
}) {
  return (
    <group>
      <Block size={size} position={[0, -size[1] / 2, 0]} color={color} radius={0.18} />
      <Block
        size={[size[0] - 0.02, 0.06, size[2] - 0.02]}
        position={[0, -size[1] - 0.02, 0]}
        color={clay.concreteShade}
        radius={0.03}
      />
    </group>
  );
}

/* ----- Money ---------------------------------------------------------------------------------- */

/** A cedi coin, gold, standing on its edge or lying flat. */
export function Coin({
  position = [0, 0, 0],
  rotation = [Math.PI / 2, 0, 0],
  scale = 1,
}: {
  readonly position?: Vec3;
  readonly rotation?: Vec3;
  readonly scale?: number;
}) {
  return (
    <group position={[...position]} rotation={[...rotation]} scale={scale}>
      <mesh castShadow>
        <cylinderGeometry args={[0.16, 0.16, 0.045, 40]} />
        <Clay color={clay.gold} roughness={0.42} metalness={0.12} />
      </mesh>
      <mesh position={[0, 0.024, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.115, 0.012, 8, 40]} />
        <Clay color={clay.goldEdge} roughness={0.5} />
      </mesh>
    </group>
  );
}

/** A stack of coins, for an advance or a deposit. */
export function CoinStack({
  count,
  position = [0, 0, 0],
}: {
  readonly count: number;
  readonly position?: Vec3;
}) {
  return (
    <group position={[...position]}>
      {Array.from({ length: count }, (_, i) => (
        <Coin
          key={i}
          position={[((i * 37) % 5) * 0.006, 0.025 + i * 0.05, ((i * 13) % 3) * 0.006]}
          rotation={[0, i * 0.4, 0]}
        />
      ))}
    </group>
  );
}

/** A bundle of notes with a paper band. */
export function NoteBundle({
  position = [0, 0, 0],
  rotation = [0, 0, 0],
  layers = 6,
}: {
  readonly position?: Vec3;
  readonly rotation?: Vec3;
  readonly layers?: number;
}) {
  return (
    <group position={[...position]} rotation={[...rotation]}>
      {Array.from({ length: layers }, (_, i) => (
        <Block
          key={i}
          size={[1.1, 0.035, 0.55]}
          position={[((i * 7) % 3) * 0.012, 0.02 + i * 0.038, ((i * 5) % 3) * 0.01]}
          rotation={[0, ((i % 3) - 1) * 0.03, 0]}
          color={i % 2 === 0 ? '#5FAE8C' : '#6DBB98'}
          radius={0.012}
        />
      ))}
      <Block
        size={[0.2, layers * 0.038 + 0.03, 0.57]}
        position={[0, (layers * 0.038) / 2 + 0.01, 0]}
        color={clay.paper}
        radius={0.012}
      />
    </group>
  );
}

/* ----- Paper ---------------------------------------------------------------------------------- */

/** A sheet of paper with ruled lines; `lines` sets how many. Receipts, notices, statements. */
export function Sheet({
  size = [1.2, 1.6],
  position = [0, 0, 0],
  rotation = [0, 0, 0],
  lines = 6,
  accent = clay.evergreen,
  children,
}: {
  readonly size?: readonly [number, number];
  readonly position?: Vec3;
  readonly rotation?: Vec3;
  readonly lines?: number;
  readonly accent?: string;
  readonly children?: ReactNode;
}) {
  const [w, h] = size;
  return (
    <group position={[...position]} rotation={[...rotation]}>
      <Block size={[w, h, 0.03]} color={clay.paper} radius={0.015} />
      <Block
        size={[w * 0.5, 0.09, 0.012]}
        position={[-w * 0.18, h / 2 - 0.18, 0.02]}
        color={accent}
        radius={0.006}
      />
      {Array.from({ length: lines }, (_, i) => (
        <Block
          key={i}
          size={[w * (i % 3 === 2 ? 0.45 : 0.72), 0.04, 0.01]}
          position={[-w * (i % 3 === 2 ? 0.135 : 0), h / 2 - 0.42 - i * 0.16, 0.02]}
          color={clay.concreteShade}
          radius={0.005}
        />
      ))}
      {children}
    </group>
  );
}

/** A tick in a disc: confirmed, paid, signed. */
export function Tick({
  position = [0, 0, 0],
  rotation = [0, 0, 0],
  scale = 1,
  color = clay.evergreen,
}: {
  readonly position?: Vec3;
  readonly rotation?: Vec3;
  readonly scale?: number;
  readonly color?: string;
}) {
  return (
    <group position={[...position]} rotation={[...rotation]} scale={scale}>
      <Drum radius={0.3} height={0.08} rotation={[Math.PI / 2, 0, 0]} color={color} />
      <Block
        size={[0.1, 0.05, 0.05]}
        position={[-0.07, -0.02, 0.06]}
        rotation={[0, 0, -Math.PI / 4]}
        color={clay.white}
        radius={0.02}
      />
      <Block
        size={[0.26, 0.05, 0.05]}
        position={[0.05, 0.03, 0.06]}
        rotation={[0, 0, Math.PI / 4]}
        color={clay.white}
        radius={0.02}
      />
    </group>
  );
}

/** An envelope, sealed. */
export function Envelope({
  position = [0, 0, 0],
  rotation = [0, 0, 0],
  scale = 1,
  sealColor = clay.gold,
}: {
  readonly position?: Vec3;
  readonly rotation?: Vec3;
  readonly scale?: number;
  readonly sealColor?: string;
}) {
  return (
    <group position={[...position]} rotation={[...rotation]} scale={scale}>
      <Block size={[1.4, 0.9, 0.06]} color={clay.paper} radius={0.03} />
      <mesh position={[0, 0.16, 0.035]} rotation={[0, 0, Math.PI]} scale={[1, 1, 0.07]} castShadow>
        <coneGeometry args={[0.72, 0.6, 3, 1]} />
        <Clay color={clay.sand} />
      </mesh>
      <Drum
        radius={0.12}
        height={0.05}
        position={[0, -0.02, 0.07]}
        rotation={[Math.PI / 2, 0, 0]}
        color={sealColor}
      />
    </group>
  );
}

/* ----- Devices -------------------------------------------------------------------------------- */

/** A phone standing or lying; its screen is a child group at the screen's surface. */
export function Phone({
  position = [0, 0, 0],
  rotation = [0, 0, 0],
  scale = 1,
  children,
}: {
  readonly position?: Vec3;
  readonly rotation?: Vec3;
  readonly scale?: number;
  readonly children?: ReactNode;
}) {
  return (
    <group position={[...position]} rotation={[...rotation]} scale={scale}>
      <Block size={[1, 2, 0.11]} color={clay.ink} radius={0.13} />
      <Block size={[0.9, 1.88, 0.02]} position={[0, 0, 0.05]} color={clay.paper} radius={0.09} />
      <Block size={[0.26, 0.05, 0.01]} position={[0, 0.86, 0.065]} color={clay.ink} radius={0.02} />
      <group position={[0, 0, 0.065]}>{children}</group>
    </group>
  );
}

/** What a phone shows when a tenant pays: the rent card, the amount line and the gold button. */
export function PayScreen() {
  return (
    <group>
      <Block size={[0.78, 0.62, 0.012]} position={[0, 0.5, 0]} color={clay.deep} radius={0.06} />
      <Block
        size={[0.34, 0.07, 0.01]}
        position={[-0.15, 0.66, 0.01]}
        color={clay.mint}
        radius={0.02}
      />
      <Block
        size={[0.5, 0.12, 0.01]}
        position={[-0.06, 0.5, 0.01]}
        color={clay.white}
        radius={0.03}
      />
      <Block size={[0.62, 0.04, 0.01]} position={[0, 0.32, 0.01]} color={clay.glow} radius={0.02} />
      <Block
        size={[0.4, 0.04, 0.01]}
        position={[-0.11, 0.32, 0.015]}
        color={clay.gold}
        radius={0.02}
      />
      {[0, 1, 2].map((i) => (
        <group key={i} position={[0, -0.02 - i * 0.2, 0]}>
          <Block
            size={[0.12, 0.12, 0.01]}
            position={[-0.29, 0, 0]}
            color={i === 0 ? clay.gold : clay.mintSoft}
            radius={0.03}
          />
          <Block
            size={[0.4, 0.045, 0.01]}
            position={[0.02, 0.02, 0]}
            color={clay.concreteShade}
            radius={0.02}
          />
          <Block
            size={[0.24, 0.035, 0.01]}
            position={[-0.06, -0.04, 0]}
            color={clay.concrete}
            radius={0.015}
          />
        </group>
      ))}
      <Block
        size={[0.78, 0.16, 0.03]}
        position={[0, -0.72, 0.01]}
        color={clay.gold}
        radius={0.06}
      />
    </group>
  );
}

/** A chat: bubbles from the tenant (white) and the landlord (mint), and a receipt card. */
export function ChatScreen() {
  const bubbles: readonly { x: number; y: number; w: number; mine: boolean }[] = [
    { x: -0.14, y: 0.66, w: 0.5, mine: false },
    { x: 0.12, y: 0.44, w: 0.52, mine: true },
    { x: -0.12, y: 0.22, w: 0.44, mine: false },
  ];
  return (
    <group>
      <Block size={[0.9, 0.2, 0.01]} position={[0, 0.84, 0]} color={clay.evergreen} radius={0.06} />
      {bubbles.map((b, i) => (
        <Block
          key={i}
          size={[b.w, 0.15, 0.012]}
          position={[b.x, b.y, 0.005]}
          color={b.mine ? clay.mintSoft : clay.white}
          radius={0.06}
        />
      ))}
      <group position={[0.06, -0.24, 0.01]}>
        <Block size={[0.62, 0.62, 0.02]} color={clay.white} radius={0.06} />
        <Block size={[0.62, 0.16, 0.021]} position={[0, 0.23, 0]} color={clay.deep} radius={0.06} />
        <Block
          size={[0.4, 0.05, 0.01]}
          position={[-0.05, 0.02, 0.012]}
          color={clay.concreteShade}
          radius={0.02}
        />
        <Block
          size={[0.3, 0.05, 0.01]}
          position={[-0.1, -0.1, 0.012]}
          color={clay.concreteShade}
          radius={0.02}
        />
        <Block
          size={[0.5, 0.07, 0.01]}
          position={[0, -0.22, 0.012]}
          color={clay.gold}
          radius={0.03}
        />
      </group>
    </group>
  );
}

/* ----- Places --------------------------------------------------------------------------------- */

/** A palm, for the street. */
export function Palm({
  position = [0, 0, 0],
  height = 2.2,
  lean = 0.12,
}: {
  readonly position?: Vec3;
  readonly height?: number;
  readonly lean?: number;
}) {
  const fronds = 7;
  return (
    <group position={[...position]} rotation={[0, 0, lean]}>
      {Array.from({ length: 6 }, (_, i) => (
        <mesh key={i} position={[0, (i + 0.5) * (height / 6), 0]} castShadow>
          <cylinderGeometry args={[0.075 - i * 0.004, 0.085 - i * 0.004, height / 6 - 0.02, 12]} />
          <Clay color={i % 2 === 0 ? clay.trunk : clay.sandDark} />
        </mesh>
      ))}
      <group position={[0, height, 0]}>
        {Array.from({ length: fronds }, (_, i) => (
          <group key={i} rotation={[0, (i / fronds) * Math.PI * 2, 0]}>
            <mesh
              position={[0.42, -0.08, 0]}
              rotation={[0, 0, -0.55]}
              scale={[1, 0.12, 0.32]}
              castShadow
            >
              <sphereGeometry args={[0.5, 16, 8]} />
              <Clay color={i % 2 === 0 ? clay.leaf : '#3C9A69'} />
            </mesh>
          </group>
        ))}
      </group>
    </group>
  );
}

/** A black water tank on a stand: on every other roof in Accra. */
export function Polytank({ position = [0, 0, 0] }: { readonly position?: Vec3 }) {
  return (
    <group position={[...position]}>
      {[-0.22, 0.22].map((x) =>
        [-0.22, 0.22].map((z) => (
          <Block
            key={`${x}${z}`}
            size={[0.06, 0.4, 0.06]}
            position={[x, 0.2, z]}
            color={clay.sandDark}
            radius={0.01}
          />
        )),
      )}
      <Block size={[0.6, 0.05, 0.6]} position={[0, 0.42, 0]} color={clay.sandDark} radius={0.02} />
      <Drum radius={0.3} height={0.62} position={[0, 0.76, 0]} color={clay.tank} roughness={0.6} />
      <mesh position={[0, 1.07, 0]} castShadow>
        <sphereGeometry args={[0.3, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2]} />
        <Clay color={clay.tank} roughness={0.6} />
      </mesh>
      <Drum radius={0.08} height={0.08} position={[0, 1.38, 0]} color={clay.tank} />
    </group>
  );
}

/** A safe with a round door: the owner's own account, where rent ends up. */
export function Vault({
  position = [0, 0, 0],
  rotation = [0, 0, 0],
  scale = 1,
  doorOpen = 0,
}: {
  readonly position?: Vec3;
  readonly rotation?: Vec3;
  readonly scale?: number;
  readonly doorOpen?: number;
}) {
  return (
    <group position={[...position]} rotation={[...rotation]} scale={scale}>
      <Block size={[1.3, 1.3, 1.1]} position={[0, 0.65, 0]} color={clay.deep} radius={0.14} />
      <Block size={[1.12, 1.12, 0.05]} position={[0, 0.65, 0.55]} color={clay.glow} radius={0.1} />
      <group position={[-0.4, 0.65, 0.6]} rotation={[0, -doorOpen, 0]}>
        <group position={[0.4, 0, 0]}>
          <Drum
            radius={0.4}
            height={0.08}
            rotation={[Math.PI / 2, 0, 0]}
            color={clay.gold}
            roughness={0.5}
          />
          <Drum
            radius={0.1}
            height={0.14}
            position={[0, 0, 0.04]}
            rotation={[Math.PI / 2, 0, 0]}
            color={clay.goldEdge}
          />
          {[0, 1, 2].map((i) => (
            <Block
              key={i}
              size={[0.52, 0.045, 0.045]}
              position={[0, 0, 0.1]}
              rotation={[0, 0, (i * Math.PI) / 3]}
              color={clay.goldEdge}
              radius={0.02}
            />
          ))}
        </group>
      </group>
      {[-0.42, 0.42].map((x) => (
        <Block
          key={x}
          size={[0.22, 0.12, 0.9]}
          position={[x, 0.02, 0]}
          color={clay.ink}
          radius={0.04}
        />
      ))}
    </group>
  );
}

/* ----- The building --------------------------------------------------------------------------- */

export interface BuildingProps {
  readonly position?: Vec3;
  readonly rotation?: Vec3;
  /** Upper floors above the shops. */
  readonly floors?: number;
  /** Windows across the front, per floor. */
  readonly bays?: number;
  /** For each window (front, then side, floor by floor from the bottom), how lit it is, 0 to 1. */
  readonly lit?: (index: number) => number;
  /** Shops on the ground floor (Osu) or a plain entrance (flats). */
  readonly shops?: boolean;
  /** How much of the building exists, 0 to 1: the register step builds it floor by floor. */
  readonly built?: number;
}

const FLOOR_H = 0.88;
const SHOP_H = 1.12;

/** An Accra mixed-use block: shops below, flats or offices above, a stair with louvres, a tank. */
export function Building({
  position = [0, 0, 0],
  rotation = [0, 0, 0],
  floors = 3,
  bays = 4,
  lit = () => 0,
  shops = true,
  built = 1,
}: BuildingProps) {
  const width = bays * 0.9 + 0.3;
  const depth = 2.7;
  const shownFloors = Math.min(floors, Math.ceil(built * floors - 1e-6));
  const top = SHOP_H + shownFloors * FLOOR_H;
  const sideBays = 3;
  return (
    <group position={[...position]} rotation={[...rotation]}>
      {/* Ground floor */}
      <Block
        size={[width, SHOP_H, depth]}
        position={[0, SHOP_H / 2, 0]}
        color={clay.sandShade}
        radius={0.05}
      />
      {shops ? (
        Array.from({ length: bays }, (_, i) => {
          const x = -width / 2 + 0.15 + 0.45 + i * 0.9;
          return (
            <group key={i} position={[x, 0, depth / 2]}>
              <Block
                size={[0.7, 0.8, 0.06]}
                position={[0, 0.42, 0.01]}
                color={clay.glass}
                radius={0.03}
                roughness={0.35}
              />
              <Block
                size={[0.78, 0.06, 0.42]}
                position={[0, 0.94, 0.2]}
                rotation={[0.32, 0, 0]}
                color={i % 2 === 0 ? clay.evergreen : clay.gold}
                radius={0.02}
              />
            </group>
          );
        })
      ) : (
        <Block
          size={[0.7, 0.86, 0.06]}
          position={[0, 0.45, depth / 2 + 0.01]}
          color={clay.glass}
          radius={0.03}
        />
      )}

      {/* Upper floors */}
      {Array.from({ length: shownFloors }, (_, f) => {
        const y = SHOP_H + f * FLOOR_H;
        return (
          <group key={f} position={[0, y, 0]}>
            <Block
              size={[width + 0.12, 0.1, depth + 0.12]}
              position={[0, 0.02, 0]}
              color={clay.sandDark}
              radius={0.03}
            />
            <Block
              size={[width, FLOOR_H - 0.04, depth]}
              position={[0, FLOOR_H / 2 + 0.02, 0]}
              color={clay.sand}
              radius={0.04}
            />
            {Array.from({ length: bays }, (_, b) => {
              const index = f * (bays + sideBays) + b;
              const glow = lit(index);
              const x = -width / 2 + 0.6 + b * 0.9;
              return (
                <group key={b} position={[x, FLOOR_H / 2 + 0.04, depth / 2]}>
                  <Block
                    size={[0.58, 0.52, 0.06]}
                    position={[0, 0, 0.005]}
                    color={clay.sandDark}
                    radius={0.02}
                  />
                  <Block
                    size={[0.48, 0.42, 0.06]}
                    position={[0, 0, 0.02]}
                    color={glow > 0.01 ? clay.gold : clay.glass}
                    emissive={clay.gold}
                    emissiveIntensity={glow * 0.9}
                    roughness={0.4}
                    radius={0.02}
                  />
                  <Block
                    size={[0.04, 0.42, 0.07]}
                    position={[0, 0, 0.03]}
                    color={clay.sandDark}
                    radius={0.01}
                  />
                </group>
              );
            })}
            {Array.from({ length: sideBays }, (_, s) => {
              const index = f * (bays + sideBays) + bays + s;
              const glow = lit(index);
              const z = -depth / 2 + 0.55 + s * 0.8;
              return (
                <group key={s} position={[width / 2, FLOOR_H / 2 + 0.04, z]}>
                  <Block
                    size={[0.06, 0.52, 0.5]}
                    position={[0.005, 0, 0]}
                    color={clay.sandDark}
                    radius={0.02}
                  />
                  <Block
                    size={[0.06, 0.42, 0.4]}
                    position={[0.02, 0, 0]}
                    color={glow > 0.01 ? clay.gold : clay.glass}
                    emissive={clay.gold}
                    emissiveIntensity={glow * 0.9}
                    roughness={0.4}
                    radius={0.02}
                  />
                </group>
              );
            })}
          </group>
        );
      })}

      {/* The stair tower with its louvres, on the left */}
      {shownFloors > 0 && (
        <group position={[-width / 2 - 0.34, 0, depth / 2 - 0.6]}>
          <Block
            size={[0.7, top + 0.3, 1.1]}
            position={[0, (top + 0.3) / 2, 0]}
            color={clay.evergreen}
            radius={0.05}
          />
          {Array.from({ length: Math.max(0, Math.floor((top - 0.6) / 0.16)) }, (_, i) => (
            <Block
              key={i}
              size={[0.5, 0.05, 0.05]}
              position={[0, 0.5 + i * 0.16, 0.57]}
              color={clay.mint}
              radius={0.015}
            />
          ))}
        </group>
      )}

      {/* The roof */}
      {built >= 1 && (
        <group position={[0, top, 0]}>
          <Block
            size={[width + 0.12, 0.14, depth + 0.12]}
            position={[0, 0.07, 0]}
            color={clay.sandDark}
            radius={0.03}
          />
          <Block
            size={[width, 0.22, 0.08]}
            position={[0, 0.24, depth / 2 + 0.02]}
            color={clay.sand}
            radius={0.02}
          />
          <Block
            size={[width, 0.22, 0.08]}
            position={[0, 0.24, -depth / 2 - 0.02]}
            color={clay.sand}
            radius={0.02}
          />
          <Block
            size={[0.08, 0.22, depth]}
            position={[width / 2 + 0.02, 0.24, 0]}
            color={clay.sand}
            radius={0.02}
          />
          <Polytank position={[width / 2 - 0.6, 0.14, -0.55]} />
          <Block
            size={[0.5, 0.32, 0.36]}
            position={[-width / 2 + 0.7, 0.3, -0.6]}
            color={clay.concrete}
            radius={0.05}
          />
        </group>
      )}
    </group>
  );
}

/** A compound house: rooms round a courtyard, one storey, a gate (Legon). */
export function CompoundHouse({
  position = [0, 0, 0],
  lit = () => 0,
}: {
  readonly position?: Vec3;
  readonly lit?: (index: number) => number;
}) {
  const rooms = 4;
  const side = 3.4;
  const doors: { x: number; z: number; r: number }[] = [];
  for (let i = 0; i < rooms; i++)
    doors.push({ x: -side / 2 + 0.55 + i * 0.78, z: -side / 2 + 0.62, r: 0 });
  return (
    <group position={[...position]}>
      <Block
        size={[side, 0.08, side]}
        position={[0, 0.04, 0]}
        color={clay.concreteShade}
        radius={0.04}
      />
      {/* back and side wings */}
      <Block
        size={[side, 0.95, 0.8]}
        position={[0, 0.5, -side / 2 + 0.4]}
        color={clay.sand}
        radius={0.05}
      />
      <Block
        size={[0.8, 0.95, side - 1.6]}
        position={[-side / 2 + 0.4, 0.5, 0]}
        color={clay.sand}
        radius={0.05}
      />
      <Block
        size={[0.8, 0.95, side - 1.6]}
        position={[side / 2 - 0.4, 0.5, 0]}
        color={clay.sand}
        radius={0.05}
      />
      {/* roofs */}
      <Block
        size={[side + 0.1, 0.08, 0.95]}
        position={[0, 1.0, -side / 2 + 0.4]}
        rotation={[0.12, 0, 0]}
        color={clay.evergreen}
        radius={0.02}
      />
      <Block
        size={[0.95, 0.08, side - 1.5]}
        position={[-side / 2 + 0.4, 1.0, 0]}
        rotation={[0, 0, -0.12]}
        color={clay.evergreen}
        radius={0.02}
      />
      <Block
        size={[0.95, 0.08, side - 1.5]}
        position={[side / 2 - 0.4, 1.0, 0]}
        rotation={[0, 0, 0.12]}
        color={clay.evergreen}
        radius={0.02}
      />
      {/* front wall and gate */}
      <Block
        size={[side / 2 - 0.4, 0.6, 0.14]}
        position={[-side / 4 - 0.2, 0.3, side / 2 - 0.07]}
        color={clay.sandShade}
        radius={0.03}
      />
      <Block
        size={[side / 2 - 0.4, 0.6, 0.14]}
        position={[side / 4 + 0.2, 0.3, side / 2 - 0.07]}
        color={clay.sandShade}
        radius={0.03}
      />
      <Block
        size={[0.78, 0.55, 0.05]}
        position={[0, 0.3, side / 2 - 0.05]}
        color={clay.deep}
        radius={0.02}
      />
      {/* room doors facing the courtyard */}
      {doors.map((d, i) => (
        <Block
          key={i}
          size={[0.34, 0.6, 0.05]}
          position={[d.x, 0.36, d.z + 0.2]}
          color={lit(i) > 0.01 ? clay.gold : clay.glass}
          emissive={clay.gold}
          emissiveIntensity={lit(i) * 0.8}
          radius={0.02}
        />
      ))}
      <Polytank position={[side / 2 - 0.4, 1.02, -side / 2 + 0.4]} />
    </group>
  );
}

/* ----- Motion helpers ------------------------------------------------------------------------- */

/** A gentle bob, for objects that float in a still scene's live version. Stops when `active` is false. */
export function Float({
  children,
  active,
  amplitude = 0.06,
  speed = 1,
}: {
  readonly children: ReactNode;
  readonly active: boolean;
  readonly amplitude?: number;
  readonly speed?: number;
}) {
  const ref = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (!ref.current || !active) return;
    ref.current.position.y = Math.sin(clock.elapsedTime * speed) * amplitude;
  });
  return <group ref={ref}>{children}</group>;
}

/** A dashed path on the ground between two points: the route rent takes. */
export function GroundPath({
  from,
  to,
  color = clay.gold,
  dashes = 10,
}: {
  readonly from: Vec3;
  readonly to: Vec3;
  readonly color?: string;
  readonly dashes?: number;
}) {
  const parts = useMemo(() => {
    const a = new THREE.Vector3(...from);
    const b = new THREE.Vector3(...to);
    const angle = Math.atan2(b.x - a.x, b.z - a.z);
    return Array.from({ length: dashes }, (_, i) => {
      const t = (i + 0.5) / dashes;
      const p = a.clone().lerp(b, t);
      return { p: [p.x, p.y, p.z] as const, angle };
    });
  }, [from, to, dashes]);
  const length = new THREE.Vector3(...from).distanceTo(new THREE.Vector3(...to)) / dashes;
  return (
    <group>
      {parts.map(({ p, angle }, i) => (
        <Block
          key={i}
          size={[0.09, 0.025, length * 0.55]}
          position={p}
          rotation={[0, angle, 0]}
          color={color}
          radius={0.01}
        />
      ))}
    </group>
  );
}
