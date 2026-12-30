///|
test "fog harbor echo has one causal break and health 80" {
  let report = check(fog_harbor_echo())
  assert_eq(report.node_count, 6)
  assert_eq(report.reachable_count, 6)
  assert_eq(report.issues.length(), 1)
  assert_eq(report.health, 80)
  assert_eq(report.issues[0].kind, IssueKind::CausalBreak)
  assert_eq(report.issues[0].node_id, "tower-door")
}

///|
test "repaired fog harbor echo is clean with health 100" {
  let report = check(fog_harbor_echo_fixed())
  assert_eq(report.issues.length(), 0)
  assert_eq(report.health, 100)
}

///|
test "unreachable node and dead end are reported" {
  let g : Graph = {
    start_id: "a",
    nodes: [
      { id: "a", title: "A", gives: "", requires: "", is_ending: false, },
      { id: "b", title: "B", gives: "", requires: "", is_ending: false, },
      { id: "c", title: "C", gives: "", requires: "", is_ending: true, },
    ],
    edges: [{ from_id: "a", to_id: "b", label: "go", }],
  }
  let report = check(g)
  // b is a dead end (-10), c is unreachable (-10)
  assert_eq(report.issues.length(), 2)
  assert_eq(report.health, 80)
}

///|
test "unknown edge endpoint is reported" {
  let g : Graph = {
    start_id: "a",
    nodes: [{ id: "a", title: "A", gives: "", requires: "", is_ending: true, }],
    edges: [{ from_id: "a", to_id: "ghost", label: "boo", }],
  }
  let report = check(g)
  assert_eq(report.issues.length(), 1)
  assert_eq(report.issues[0].kind, IssueKind::UnknownNode)
}

///|
test "health floors at zero" {
  let issues : Array[Issue] = []
  for _ in 0..<10 {
    issues.push({
      kind: IssueKind::CausalBreak,
      node_id: "x",
      detail: "d",
      fix: "f",
    })
  }
  assert_eq(health_of(issues), 0)
}

///|
test "render report mentions health" {
  let text = render_report(check(fog_harbor_echo()))
  assert_true(text.contains("health=80"))
  assert_true(text.contains("tower-door"))
}
