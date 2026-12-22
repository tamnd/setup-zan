import Mathlib.Tactic.Linarith

theorem Sample.lt_succ (x y : ℚ) (h : x < y) : x < y + 1 := by linarith
