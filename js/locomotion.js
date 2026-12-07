import * as THREE from 'three';

// Moves the player rig (the parent of the camera) in REAL metres.
// The camera itself is never moved here, so WebXR head poses stay untouched.
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const _pivot = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _rot = new THREE.Quaternion();

export class Locomotion {
  constructor(rig, camera, { walkSpeed, turnSpeedDeg, startPosition, startYawDeg }) {
    this.rig = rig;
    this.camera = camera;
    this.walkSpeed = walkSpeed;
    this.turnSpeed = THREE.MathUtils.degToRad(turnSpeedDeg);
    this.start = startPosition;
    this.startYaw = THREE.MathUtils.degToRad(startYawDeg);
    this.verticalOffset = 0; // set by VR eye-height handling
    this.moving = false;
  }

  setTurnSpeedDeg(deg) { this.turnSpeed = THREE.MathUtils.degToRad(deg); }
  get turnSpeedDeg() { return THREE.MathUtils.radToDeg(this.turnSpeed); }

  // Yaw of the head/camera around world Y (robust even when looking straight down).
  headYaw() {
    this.camera.getWorldQuaternion(_q);
    _euler.setFromQuaternion(_q, 'YXZ');
    return _euler.y;
  }

  // Rotate the rig around the world vertical axis through the HEAD position,
  // so the user turns on the spot instead of orbiting the rig origin.
  turnBy(angle) {
    if (!angle) return;
    this.camera.getWorldPosition(_pivot);
    _rot.setFromAxisAngle(Y_AXIS, angle);
    this.rig.position.sub(_pivot).applyQuaternion(_rot).add(_pivot);
    this.rig.quaternion.premultiply(_rot);
  }

  // command: { forward: -1..1, turn: -1..1 (+1 = left) , speedMultiplier }
  update(dt, command) {
    const mul = command.speedMultiplier || 1;
    this.turnBy(command.turn * this.turnSpeed * mul * dt);
    if (command.forward) {
      const yaw = this.headYaw();
      // Horizontal facing direction only: never move up or down when looking up/down.
      const step = command.forward * this.walkSpeed * mul * dt;
      this.rig.position.x += -Math.sin(yaw) * step;
      this.rig.position.z += -Math.cos(yaw) * step;
    }
    this.rig.position.y = this.verticalOffset;
    this.moving = Boolean(command.forward || command.turn);
  }

  // Put the HEAD (not just the rig origin) on the start point, facing the start direction.
  reset() {
    this.rig.position.set(this.start.x, this.verticalOffset, this.start.z);
    this.rig.quaternion.identity();
    this.rig.updateMatrixWorld(true);
    const yawNow = this.headYaw();
    this.turnBy(this.startYaw - yawNow);
    this.rig.updateMatrixWorld(true);
    this.camera.getWorldPosition(_pivot);
    this.rig.position.x += this.start.x - _pivot.x;
    this.rig.position.z += this.start.z - _pivot.z;
    this.rig.updateMatrixWorld(true);
  }
}
