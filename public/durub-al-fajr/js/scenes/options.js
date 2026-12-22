/**
 * The window of the options: three buttons in place of the quality list, the value written beside each
 * slider, and a closing button. The engine still reads and writes #quality, #amb, #sens and #resume.
 */
/** Where a slider stands between its two ends, in hundredths. */
export const percent = ({ value, min, max }) => Math.round(((value - min) / (max - min)) * 100);

export function setUpOptions(root = document) {
  const pause = root.querySelector("#pause");
  const quality = pause.querySelector("#quality");
  const choices = [...pause.querySelectorAll("[data-quality]")];
  const sliders = [...pause.querySelectorAll('input[type="range"]')];
  const show = () => {
    for (const button of choices) button.setAttribute("aria-checked", String(button.dataset.quality === quality.value));
    for (const slider of sliders) pause.querySelector(`output[for="${slider.id}"]`).textContent = `${percent(slider)}%`;
  };
  for (const button of choices) {
    button.addEventListener("click", () => {
      quality.value = button.dataset.quality;
      quality.dispatchEvent(new Event("change"));
      show();
    });
  }
  for (const slider of sliders) slider.addEventListener("input", show);
  pause.querySelector("#close-options").addEventListener("click", () => pause.querySelector("#resume").click());
  // The engine puts the saved values in after this page is read, so they are read again at every opening.
  new MutationObserver(show).observe(pause, { attributes: true, attributeFilter: ["hidden"] });
  show();
}

if (typeof document !== "undefined" && document.querySelector?.("#pause")) setUpOptions();
