import Mathlib.Tactic.Ring

theorem Sample.sq_add (a b : ℤ) : (a + b) ^ 2 = a ^ 2 + 2 * a * b + b ^ 2 := by ring
