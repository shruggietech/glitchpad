#![no_main]

use libfuzzer_sys::fuzz_target;

fuzz_target!(|bytes: &[u8]| {
    glitchpad_fuzz::odt::exercise(bytes);
});
