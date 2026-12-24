# Spike Ruling — Visual Prototype Before Full Build

- **Date**: 2026-12-24
- **Status**: authorized spike (throwaway; gates G1/G2 remain open)
- **Related design draft**: `docs/superpowers/specs/2026-12-24-christmas-wallpaper-design.md` (v3 DRAFT)

## Exact user words

> okay. just do a demo first, or prototype? cause I need to know what it
> really looks like before you complete it. it will be hard to redesign once
> you finish the whole work

## Ruling

The user explicitly asked for a demo/prototype before the full work is
completed, so they can judge the look and avoid a late redesign. Under the
`code-skills-load-protocol` L2 spike exception and the `brainstorming`
"spike to feel things out" rule, this authorizes **only** a throwaway visual
spike:

- Scope: a standalone, mouse-driven web prototype of the Aurora Wish visual
  concept — WebGL2 aurora/star sky, particle formations (Tree, Heart,
  Snowflake, Greeting), gather/bloom transitions, pointer orb/glow/gust, and
  the typography/title treatment. Enough interactivity and debug switches to
  capture 1920x1080 screenshots of every formation.
- Out of scope for the spike: native Windows host/desktop layer, WebView2,
  launchers, MediaPipe/webcam gestures, audio, tray, preview/comms relay,
  final production code, final tests, and documentation of the shippable
  product.
- Location: `prototype/` only. Product paths (`web/`, `host/`, `app/`, root
  launchers) are not created or changed by this spike. Not committed.
- Gates: G1 (design doc approval) and G2 (implementation plan approval) are
  still unpassed. The spike's results only inform design revisions and later
  planning. Keeping or productionizing any prototype code still goes through
  the normal approval flow; the prototype may be deleted after feedback is
  recorded.
