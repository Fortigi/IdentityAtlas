// The button's size scale, declared once. It sits beside Button.jsx rather
// than inside it so that file exports a component and nothing else (the
// react-refresh rule), and so a caller that keeps its own default — the
// DangerButton adapter in contexts/ModalPrimitives.jsx, which stays small where
// Button is md — can ask which names exist instead of repeating them.

export const BUTTON_SIZES = { sm: 'px-2 py-0.5', md: 'px-3 py-1' };

/** Whether `size` is one of the sizes Button accepts. */
export const isButtonSize = (size) => Object.hasOwn(BUTTON_SIZES, size);
