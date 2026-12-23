import Batteries.Data.UnionFind.Basic

def sets : Batteries.UnionFind := Batteries.UnionFind.empty.push.push

example : sets.size = 2 := rfl
