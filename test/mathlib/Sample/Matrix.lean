import Mathlib.LinearAlgebra.Matrix.Determinant.Basic

theorem Sample.det_one (n : Type) [Fintype n] [DecidableEq n] : (1 : Matrix n n ℤ).det = 1 := Matrix.det_one
