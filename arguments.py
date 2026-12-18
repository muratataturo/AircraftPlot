"""Legacy CSV argument objects. See aircraftplot.load for the public API."""

from aircraftplot import Parameters, load


class NormalArguments(Parameters):
    def __init__(self, args):
        super().__init__(**vars(load(args.cname)))


class DroneArguments(NormalArguments):
    pass
