"""Compatibility with the 2020 viewer, using the shared command line and mesh."""

from aircraftplot import build
from aircraftplot.cli import main, parser
from aircraftplot.plot import draw


def load_args():
    return parser().parse_args()


class AircraftView:
    def __init__(self, arg_class):
        self.arg_class = arg_class
        self.model = build(arg_class)
        self.component_names = self.pull_component_names()
        self.component_name_idx_dict = {name: i for i, name in enumerate(self.component_names)}
        self.component_geometry = []
        for name in self.component_names:
            arr = self.model.points(name)
            self.component_geometry.append(arr)
            setattr(self, name + "_arr", arr)

    def pull_component_names(self):
        return list(self.model.groups)

    def view_unit(self, name, bounds=None):
        from matplotlib import pyplot as plt

        draw(self.model.select(name), bounds=bounds)
        plt.show()

    def view_all(self, bounds=None):
        from matplotlib import pyplot as plt

        draw(self.model, bounds=bounds)
        plt.show()


if __name__ == "__main__":
    raise SystemExit(main(interactive=True))
