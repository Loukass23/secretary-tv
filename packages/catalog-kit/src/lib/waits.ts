// A film or a video while Secretary's assistant is over it: it waits if it was playing, and goes on once the assistant is
// closed. One that was paused stays so, and one the viewer started again meanwhile is left alone.
export function waiting() {
  let held = false;
  return {
    /** The assistant opens: whether to pause. */
    hold: (playing: boolean): boolean => (held = playing),
    /** It is closed: whether to play. */
    release(playing: boolean): boolean {
      const go = held && !playing;
      held = false;
      return go;
    },
  };
}
