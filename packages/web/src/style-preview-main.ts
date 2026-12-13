// The entry point of the hidden window of `--style-preview`: it draws made-up states of the styles
// of a folder when the main process asks (`window.ordStylePreview`), and shows nothing. It talks
// to no part of the application: the styles and what they need come with the request.
import './fonts.css';
// The CSP forbids eval(); this module swaps PixiJS's generated-code paths for
// eval-free ones. It must be imported before anything renders.
import 'pixi.js/unsafe-eval';
import { startStylePreview } from './style-preview/preview-page.ts';

startStylePreview();
