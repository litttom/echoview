/**
 * EchoView shared contracts (plan step C0, §4 decision 1).
 *
 * The one place the patient frame, its conversion to Three.js, the probe pose,
 * scan plane, screen convention, part schema and heart state are defined.
 * Every other module imports them from here (`src/core`), never from the files.
 * Pure TypeScript: no Three.js or DOM dependency.
 */
export * from './vec';
export * from './frame';
export * from './probe';
export * from './sector';
export * from './screen';
export * from './parts';
export * from './phase';
export * from './state';
