import Dep

def greeting : String := "hello, " ++ Dep.name

theorem dep_name : Dep.name = "zan" := rfl
