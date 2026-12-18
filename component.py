"""Legacy point arrays derived from the same geometry as the mesh API."""

from aircraftplot import build


def compute_cockpit_arr(arg_class):
    return build(arg_class).points("cockpit")


def compute_cabin_arr(arg_class):
    return build(arg_class).points("cabin")


def compute_after_cabin_arr(arg_class):
    return build(arg_class).points("after_cabin")


def compute_main_wing_arr(arg_class):
    return build(arg_class).points("main_wing")


def compute_horizontal_wing(arg_class):
    return build(arg_class).points("hori_wing")


def compute_vertical_wing(arg_class):
    return build(arg_class).points("vert_wing")


def compute_engine_lower_main_wing(arg_class, main_wing_arr):
    return build(arg_class.updated(engine_settings="lower_mainwing")).points("engine")


def compute_engine_upper_main_wing(arg_class, main_wing_arr):
    return build(arg_class.updated(engine_settings="upper_mainwing")).points("engine")


def compute_engine_upper_cabin(arg_class, cabin_arr):
    return build(arg_class.updated(engine_settings="upper_cabin")).points("engine")


def compute_distributed_fan_at_main_wing(arg_class, main_wing_arr):
    mount = (
        "lower_mainwing" if arg_class.dist_fan_settings == "lower_mainwing" else "upper_mainwing"
    )
    return build(arg_class.updated(dist_fan_settings=mount)).points("distributed_fan")


def compute_distributed_fan_upper_cabin(arg_class, cabin_arr):
    return build(arg_class.updated(dist_fan_settings="upper_cabin")).points("distributed_fan")


def compute_propeller_with_normal_position(arg_class, cabin_arr):
    model = build(arg_class)
    return model.points("propeller"), model.points("arm")
