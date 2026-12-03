# M2/M3 demo workspace

A complete Tenon M2/M3 project: schemas, a reusable train scene, a level that instances
it, a GLB mesh asset, and a runtime event harness. Requires Exo shell **0.11.0+** for the
scene companion panels; the panels use active-editor context introduced in Exo 0.10.0.

```text
m2-workspace/
├─ exo.json
├─ project.json
├─ assets/
│  └─ cube.glb
├─ levels/
│  └─ level01.scene.json
├─ scenes/
│  └─ train.scene.json
└─ schemas/
   ├─ gameA.schema.json
   └─ shared.schema.json
```

## Open it

1. Open this folder as the workspace in the [Exo shell](https://mode777.github.io/exo-editor/)
   and approve the Tenon plugin consent prompt.
2. Open `project.json` in the **Tenon Project** editor. Confirm the import map and
   that the project reports no validation errors.
3. Open `scenes/train.scene.json`. The viewport shows the body, wheels, and the
   button mount. Select **Engine** to see the promoted `power` field.
4. Open `levels/level01.scene.json`. The train is a scene instance; the button is
   attached to its `button_0` slot.
5. Move the train. The attached button moves with it.
6. Select the train instance, override the promoted `power` field in the **Inspector**
   panel, and inspect the **Public surface** and **Debug expansion** tabs in the
   **Inspection** bottom panel.
7. Open the scene toolbar's **Runtime** harness. On **Bindings**, bind
   `Train · onButtonPressed` to `Rotate entity`, target `door_1`, axis `Y`, `90` degrees.
8. On **Events**, emit `train_1.onButtonPressed`. The door swings open in the viewport and
   the **Event log** records the binding result. Emit `train_1.onButtonHeld` to enter and
   log the typed `seconds` payload.
9. Save the level. The runtime binding and door rotation are not part of the saved scene;
   the event harness is debug state, not authoring data.

## What it demonstrates

- `project.json` maps `gameA` and `shared` to project-relative schema locations.
- `gameA` imports `shared@1.0.0`, composes `shared:tintable`, and uses
  `shared:Tone` through its composed definition.
- `scenes/train.scene.json` has a `gameA:train` root, mesh children, an `engine`
  entity whose `power` field is promoted to the scene root, a `button_0` slot, and an
  internal `start_button` whose `pressed` and typed `held` events are promoted as
  `onButtonPressed` and `onButtonHeld`.
- `levels/level01.scene.json` instances the train, overrides `power`, attaches a
  `gameA:button` entity through the slot, and contains a hinged door that the runtime
  harness can rotate from the promoted train event.
- `assets/cube.glb` is a real glTF binary used by the body and wheel mesh instances.
- Scene and asset references use workspace-absolute paths (`/scenes/…`, `/assets/…`);
  scene-relative paths (`../assets/…`) are equally valid and resolved against the
  containing scene.

## Disposable generator cache

When this workspace contains generator-enabled GLBs, the Tenon scene editor writes derived
node bakes under `.tenon/generators/`. The folder is gitignored and safe to delete; deleting it
only forces the generator to run again on the next scene load.
