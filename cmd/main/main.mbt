///|
/// CLI demo: check Fog Harbor Echo before and after the repair.
fn main {
  println("== Fog Harbor Echo (before fix) ==")
  println(@lib.render_report(@lib.check(@lib.fog_harbor_echo())))
  println("== Fog Harbor Echo (after fix) ==")
  println(@lib.render_report(@lib.check(@lib.fog_harbor_echo_fixed())))
}
