# Forward+ Rendering: Progress & Next Steps

Status as of 2026-12-05 (part 2: light-culling compute pass).

## Frame structure (`recordCommandBuffer()` in `main.cpp`)

1. Shadow map pass (`vkCmdBeginRendering`)
2. Depth prepass (`vkCmdBeginRendering`) → depth image transitioned to `SHADER_READ_ONLY_OPTIMAL`
3. **Light-culling compute pass** (no `vkCmdBeginRendering`; compute runs outside any rendering scope)
   - `vkCmdBindShadersEXT` with `VK_SHADER_STAGE_COMPUTE_BIT`
   - bind set 0 (`mLightCullingReadDescriptorSets`) and set 1 (`mLightCullingWriteDescriptorSets`) at `VK_PIPELINE_BIND_POINT_COMPUTE`
   - push constant `viewport_size`
   - `vkCmdDispatch(mTileSizeX, mTileSizeY, 1)`
   - buffer barrier on the tile light buffer: `COMPUTE_SHADER / SHADER_WRITE` → `FRAGMENT_SHADER / SHADER_READ`
4. Color pass (Lambert, MSAA)
5. ImGui pass

## Done

- [x] Compute pass recorded between the depth prepass and the color pass.
- [x] Depth → shader-read barrier (`utility.cpp`) now uses src `EARLY|LATE_FRAGMENT_TESTS`, dst `FRAGMENT_SHADER|COMPUTE_SHADER`.
- [x] Depth prepass images/views/memory are per frame in flight (`MAX_FRAMES_IN_FLIGHT`), indexed by `currentFrameIndex`, the same way as their descriptor sets.
- [x] Tile light buffers are per frame in flight and sized with `sizeof(uint32_t)` to match the std430 `uint` array in `forwardPlus.comp`.
- [x] Tile counts round up: `mTileSizeX/Y = (extent + TILE_SIZE - 1) / TILE_SIZE`, used for both the buffer size and the dispatch.
- [x] `recreateSwapChain()` recreates the depth prepass images and tile buffers, then calls
      `updateLightCullingDescriptorSets()` to rewrite the depth image (read set, binding 0) and the tile buffer (write set, binding 0).

## TODO (next session)

### 1. Fix the depth range test in `shaders/forwardPlus.comp` (bug)
`lightIntersectsTile()` compares the light's **view-space z** with `frustumMinDepth/MaxDepth`, which are
**raw depth-buffer values** (non-linear, [0,1]). Convert the tile's min/max depth to view space first:

```glsl
float toViewZ(float d) {
    vec4 p = CameraUniform.inverse_proj * vec4(0.0, 0.0, d, 1.0);
    return p.z / p.w;          // negative in front of the camera (GLM convention)
}
float tileNearZ = toViewZ(uintBitsToFloat(tileMinDepth));  // larger (less negative)
float tileFarZ  = toViewZ(uintBitsToFloat(tileMaxDepth));
// cull if the sphere is entirely in front of near or entirely behind far
if (lightCenter.z - radius > tileNearZ || lightCenter.z + radius < tileFarZ) return false;
```

### 2. Loop over the actual point light count in the compute shader
The culling loop runs up to `MAX_POINT_LIGHTS` (1024), so unused or stale entries get tested.
Pass the real point light count (push constant or camera UBO) and loop up to it.

### 3. Use the tile light list in the color pass (`lambert.frag`)
- Add a descriptor set (or binding) for `mLightCullingTileLightStorageBuffers[currentFrameIndex]`,
  stage `VK_SHADER_STAGE_FRAGMENT_BIT`, readonly std430 `uint[]`.
- In the fragment shader: `tile = ivec2(gl_FragCoord.xy) / TILE_SIZE`,
  `tileIndex = tile.y * numTilesX + tile.x`, `base = tileIndex * (MAX_LIGHTS_PER_TILE + 1)`,
  `count = list[base]`, light indices are at `list[base + 1 + i]`.
- Pass `numTilesX` to the fragment shader (push constant or UBO).
- **Also rewrite this descriptor in `recreateSwapChain()`**: the tile buffers are recreated on resize.
- Add the new descriptors to the descriptor pool sizes and `maxSets` in `createDescriptorPool()`.

### 4. Minor cleanups
- Rename `mTileSizeX/Y` → `mNumTilesX/Y` (they are counts, not sizes).
- Keep `TILE_SIZE` and `MAX_LIGHTS_PER_TILE` in sync between `main.cpp` and `forwardPlus.comp`
  (`MAX_LIGHTS_PER_TILE + 1` uints per tile: the count followed by the indices).

## Notes / rationale

- **Why per frame in flight depth prepass images:** a single shared image would need a barrier that waits
  for the previous frame's compute reads (WAR) before the next prepass writes. The current
  `UNDEFINED → DEPTH_ATTACHMENT` barrier uses `TOP_OF_PIPE` as its source stage, so it doesn't provide that wait. One copy per frame avoids the problem.
- `drawFrame()` waits on `mInFlightFences[mCurrentFrame]` before recording, so per frame resources indexed
  by `currentFrameIndex` are safe to reuse.
- Descriptor sets can be updated in `recreateSwapChain()` because `vkDeviceWaitIdle()` runs first.
