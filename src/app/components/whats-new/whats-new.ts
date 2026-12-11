import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Router } from '@angular/router';
import { PreferencesService } from '../../services/preferences.service';
import { PointerActionDirective } from '../../directives/pointer-action.directive';
import { APP_VERSION } from '../../app.version';

@Component({
  selector: 'app-whats-new',
  templateUrl: './whats-new.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [PointerActionDirective],
})
export class WhatsNewComponent {
  private readonly preferences = inject(PreferencesService);
  protected readonly router = inject(Router);
  protected readonly version = APP_VERSION;
  protected readonly sourceUrl = 'https://github.com/splastiq/vibeskrtch';
  protected readonly releases = [
    { version: '1.13.2', title: 'Room for the record.', changes: [
      'Reworked the standalone PWA layout to use the full large viewport without a fixed container or visual-viewport height cap. Safe-area padding is retained and the record adapts to the remaining space.',
      'Expanded layout diagnostics for troubleshooting iPhone screen geometry. Device verification is still needed.',
    ] },
    { version: '1.13.1', title: 'Stay awake. Keep scratching.', changes: [
      'Restored direct audio output without a media-element bridge. Scratch gestures now send audio updates immediately and reset when interrupted.',
      'New Keep Screen Awake setting, enabled by default, prevents automatic screen lock when supported over HTTPS. Manual locking and system restrictions still apply.',
      'Constrained the standalone player to the visible viewport to keep bottom controls inside the safe area.',
      'Lock-screen media controls remain available, but uninterrupted playback under iOS screen lock is not guaranteed.',
    ] },
    { version: '1.13.0', title: 'Make it yours.', changes: [
      'Choose one of six accent colors, including monochrome waveform progress, and enjoy translucent blurred menus.',
      'Loop sizes now count beats, not bars. Hold LOOP to cycle 4, 8, 16, 32 beats; tap to toggle the loop.',
      'Fine-tune pitch with 0.1% minus/plus steps and independently show or hide Mute and Reverse buttons.',
      'BPM and key share a compact contrast badge. File drops are accepted only in the track header.',
      'Reduced unwanted text selection and long-press callouts on touch controls; improved full-height PWA layout.',
      'Added media-element audio output, playback audio-session mode and lock-screen media controls for background playback. Behavior under iOS screen lock still needs device verification.',
    ] },
    { version: '1.12.0', title: 'More room to play.', changes: [
      'The player fills the screen height; the record adapts to the space left by visible controls on mobile and desktop.',
      'The LOOP button now shows its length in a badge instead of a message below the player.',
      'Drag and drop an audio file onto the desktop player to replace the current track.',
      'Loading placeholders for track details, artwork and waveform. Play and scratching become available when the track is ready.',
    ] },
    { version: '1.11.0', title: 'A new audio engine.', changes: [
      'AudioWorklet audio rendering and SoundTouchJS WSOLA Key Lock replace the simplified pitch-lock algorithm. Requires HTTPS or localhost; non-secure connections retain vinyl playback without Key Lock.',
      'Playback, scratching, reverse, bar loops and motor ramps render on the audio thread, independently of interface updates.',
      'Key Lock supports 25%-250% speed; scratching, motor ramps and speeds outside this range retain vinyl-style pitch changes.',
      'The audio processor is bundled locally and cached for offline PWA use, with explicit warnings when Key Lock is unavailable.',
    ] },
    { version: '1.10.0', title: 'Stay in the loop.', changes: [
      'Active bar loops are highlighted in lime green on the waveform, including while zooming and scratching.',
      'Set a 4/4 bar loop from the current playhead using the LOOP button; press again to exit. Choose 4, 8 (default), 16 or 32 bars and toggle button visibility in settings. Requires detected track BPM and enough remaining audio.',
      'Loop settings follow Theme: choose the length first, then show or hide the LOOP button. Both preferences are remembered.',
      'Bar loops are independent of Repeat Track, follow pitch and reverse playback, and clear when loading a track, rewinding or seeking outside the loop.',
    ] },
    { version: '1.9.0', title: 'Nudge the label.', changes: [
      'Move around the center label clockwise to temporarily speed up playback by 8%, or counterclockwise to slow it down by 8%.',
      'Playback returns to the pitch setting when you release the label or stop moving for 140 milliseconds. The outer record surface still controls scratching.',
    ] },
    { version: '1.8.0', title: 'Know what you play.', changes: [
      'Automatic key and BPM detection for every track, shown above the waveform in Camelot and musical notation (for example, 128 BPM · 8A · Am).',
      'BPM follows the pitch fader, like in DJ software.',
      'Analysis runs once per track in the background and is remembered, so reloading a track is instant. Playback and scratching are not affected.',
      'A colored three-band waveform: red for bass, green for mids, blue for highs. The played part is bright, the rest is dimmed.',
      'New settings switches: Waveform, Colored Waveform and Pitch Bend +/-. With the waveform hidden, time, BPM and key stay visible.',
      'VIBESKRTCH is now open source under the AGPL-3.0 license; key and BPM detection is powered by Essentia.js.',
    ] },
    { version: '1.7.1', title: 'Cooler and smoother.', changes: [
      'Much lower CPU and GPU load during playback and scratching, so iPad stays cooler and the battery lasts longer.',
      'The record now spins on its own GPU layer; its shadow stays put like a real platter.',
      'A new lightweight waveform: drawn once per track, with a sharp 5-second view while scratching.',
      'Track tags and artwork are read in the background, and large covers are downsized for faster loading.',
    ] },
    { version: '1.7.0', title: 'A better pocket deck.', changes: [
      'One vertical player layout on every screen, framed in a compact centered panel on desktop.',
      'Improved edge-to-edge iPhone PWA layout, theme-matched safe areas, and extra space below the status bar.',
      'Improved audio activation on the first Play gesture on iPhone without queuing playback toggles.',
      'Track title and artist on separate lines beside the artwork, with filename fallback and ellipsis for long names.',
      'Tap the artwork or track name to open track loading, without a dropdown arrow. Load Track and Default Track moved out of settings.',
      'Settings open through a compact, muted gear icon without a button frame.',
      'Slimmer, rounded orange pitch fader matching Play, with position ticks and double-tap reset.',
      'Hold the unframed minus or plus symbol beside the record for a temporary 8% speed bend; release to return to the pitch setting. Supports multitouch and keyboard input.',
      'Optional Key Lock keeps the original key when changing playback tempo; scratching and motor ramps retain vinyl-style pitch changes.',
      'An independent 0-100% app volume fader at the top of settings, remembered between sessions.',
      'Padded app icons with a white background, including a dedicated iPhone home-screen icon.',
      'A first-visit modal popup reminds you to turn off Silent Mode, increase media volume and press Play. Dismissing it is remembered.',
    ] },
    { version: '1.6.0', title: 'More feel. More control.', changes: [
      'Optional realistic vinyl start and stop: a one-second motor ramp that changes both sound and record rotation, including reverse playback.',
      'Read embedded track artwork and display it on the record label and beside the track name.',
      'Show Artist - Title from audio metadata, with the filename as a fallback.',
      'A dedicated settings menu component with compact, equal-width controls and a What\'s New page.',
      'English interface, tooltips and accessibility labels throughout the app.',
      'Play/Pause, CUE, rewind and reverse controls work with pointer events, allowing a second finger to operate them while scratching. Keyboard activation remains available.',
    ] },
    { version: '1.5.0', title: 'Get closer to the waveform.', changes: [
      'A continuous filled waveform, replacing separated bars.',
      'Smooth zoom while holding the record: a five-second window follows the playhead, then returns to the full track on release.',
      'Cursor and CUE flags stay at their original thickness and size during zoom, synchronized with waveform progress.',
      'Drag-to-seek on the waveform using mouse or touch, including while zoomed.',
      'Hold-to-mute: sound returns when the button is released, without pausing the track.',
      'Track name in the header with ellipsis for long names; app name and version moved into the menu.',
    ] },
    { version: '1.4.0', title: 'Make the deck your own.', changes: [
      'Choose 4 or 8 CUE points. Each has a unique color shared by its button and waveform flag.',
      'Switching to 4 points hides the extra points without deleting their positions.',
      'Select a pitch range of +/-8%, 16%, 50% or 100%; default is 8%.',
      'Flat, theme-aware pitch fader with double-tap reset and keyboard controls.',
      'Optional rotating record sticker for tracking movement; enabled by default, with the decorative glare removed.',
      'Loop moved into the menu, enabled by default and remembered between sessions.',
    ] },
    { version: '1.3.0', title: 'Your pocket turntable.', changes: [
      'Installable PWA with standalone presentation, app icons and service-worker caching in production.',
      'Edge-to-edge mobile layout with a full-width record, safe-area padding for Dynamic Island and the home indicator, and internal scrolling when needed.',
      'Light, Dark and System themes; neutral asphalt background in the dark theme and matching safe-area colors.',
      'Menu switches for pitch-panel visibility and record sticker, remembered locally. Pitch panel hidden by default.',
      'Improved Safari iOS file selection and audio activation by tapping the record.',
      'Idle optimization: suspend the audio engine and stop visual updates when playback and scratching are inactive.',
    ] },
    { version: '1.2.0', title: 'Find your cue.', changes: [
      'Four hot CUE buttons: set a point, jump back to it, and hold to delete it.',
      'Save CUE positions separately for each track using IndexedDB.',
      'Colored CUE markers on the waveform.',
      'Reverse playback and track looping, with record rotation following playback direction.',
      'Restore the last loaded track at startup, or load the built-in track if no saved track is available. Restored tracks start paused at the beginning.',
    ] },
    { version: '1.1.0', title: 'Put your hands on it.', changes: [
      'Load your own audio files locally, without uploading them to a server.',
      'Circular gestures scrub forward and backward; rapid direction changes create scratch sounds from the loaded track itself.',
      'Continuous record rotation linked to the audio position, with pause and back-to-start controls.',
      'Pitch control changes playback speed and pitch together, including after releasing the record.',
      'Waveform overview, playback progress and elapsed/total time.',
      'Improved sample interpolation and short smoothing transitions to reduce digital clicks during scratching.',
    ] },
    { version: '1.0.0', title: 'The first spin.', changes: [
      'A minimal player with the built-in scratch_tool.mp3 track.',
      'A vinyl record that rotates during playback.',
      'One Play button to start the track.',
    ] },
  ];
}
