// Time-resolved battery and solid contact on the original, undeformed TET4
// mesh. Use one fresh instance for this study, independent of the flow solve.
// Nodal temperatures occupy [0,nn), one cell-group temperature is at nn.
static struct {
  double *mass, *air, *contact, *lump, *diag;
  double *state, *stage, *change, *ap, *p, *r;
  double initial, k, ua, heat, loss, exchanged, seconds;
  double peak_residual, values[17];
  int iterations;
} flight;

EXPORT(cycle_mesh)
int cycle_mesh(double *xyz, int count, int *cells, int elements, int *faces,
               int triangles) {
  if (!xyz || !cells || !faces || nn || ne || count < 4 || count > 55000 ||
      elements < 1 || elements > 260000 || triangles < 4 || triangles > 150000)
    return BAD_INPUT;
  for (int i = 0; i < count * 3; ++i)
    if (!(fabs(xyz[i]) <= 1e6))
      return BAD_INPUT;
  for (int i = 0; i < elements * 4; ++i)
    if (cells[i] < 0 || cells[i] >= count)
      return BAD_INPUT;
  for (int i = 0; i < triangles * 3; ++i)
    if (faces[i] < 0 || faces[i] >= count)
      return BAD_INPUT;
  // Here all lengths are in metres, even inside the gradient kernel.
  spacing = 1;
  points = xyz;
  nn = count;
  ne = elements;
  triangle_count = triangles;
  tetra = cells;
  boundary = faces;
  info.nodes = nn;
  info.solidCells = ne;
  info.skinFaces = triangle_count;
  return tet_gradients();
}

static int cycle_info(double watts, double ambient) {
  double low = 1e30, high = -1e30, contact = 0, cooling = 0, mean = 0;
  double stored = 0;
  for (int i = 0; i < nn; ++i) {
    double t = flight.state[i];
    low = dmin(low,t);
    high = dmax(high,t);
    mean += flight.lump[i] * t;
    contact += flight.contact[i] * t;
    stored += flight.mass[i] * (t-flight.initial);
    cooling += flight.air[i] * (t-ambient);
  }
  double core = flight.state[nn];
  double packed = flight.mass[nn] * (core-flight.initial);
  double ec = flight.heat - flight.exchanged - packed;
  double eb = flight.exchanged - flight.loss - stored;
  double ref = dmax(1, flight.heat + fabs(flight.exchanged) + fabs(flight.loss));
  double balance = dmax(fabs(ec),fabs(eb));
  double values[17] = {
    flight.seconds,low,high,mean,core,contact,watts,flight.ua*(core-contact),cooling,
    flight.heat,flight.exchanged,flight.loss,packed,stored,balance,
    flight.peak_residual,flight.iterations
  };
  for (int i=0;i<17;i++)
    if (!finite(values[i]))
      return HEAT_STOP;
  if (!(low > -273.15 && high < 2500 && core > -273.15 && core < 2500))
    return HEAT_RANGE;
  if (balance > 1e-7*ref + 1e-4)
    return HEAT_STOP;
  memcpy(flight.values,values,sizeof(values));
  return OK;
}

EXPORT(cycle_init)
int cycle_init(double gross, double pack, double cells, double solid_cp,
               double cell_cp, double contact_ua, double h, double conductivity,
               double initial, int pair, double x, double y, double z,
               double radius) {
  if (!tetra || !tet_derivatives || flight.state || disp ||
      !(gross > pack && gross <= 1e8 && pack >= cells && cells > 0 &&
        solid_cp >= 100 && solid_cp <= 5000 && cell_cp >= 100 && cell_cp <= 5000 &&
        contact_ua >= 0 && contact_ua <= 1e9 && h >= 0 && h <= 1e6 &&
        conductivity > 0 && conductivity <= 5000 && initial >= -100 && initial <= 150 &&
        (pair == 0 || pair == 1) && x >= 0 && x <= 1 && fabs(y) <= 1 &&
        z >= 0 && z <= 1 && radius >= .01 && radius <= 1))
    return BAD_INPUT;
  int n = nn+1;
  flight.mass = NEW(double,n);
  flight.contact = NEW(double,nn);
  flight.lump = NEW(double,nn);
  flight.air = NEW(double,nn);
  flight.diag = NEW(double,n);
  flight.state = NEW(double,n);
  flight.stage = NEW(double,n);
  flight.change = NEW(double,n);
  flight.ap = NEW(double,n);
  flight.p = NEW(double,n);
  flight.r = NEW(double,n);
  if (oom)
    return MEMORY;
  flight.initial = initial;
  flight.k = conductivity;
  flight.ua = contact_ua;
  uintptr_t mark = cursor;
  int *owners = NEW(int,triangle_count);
  double *weights = NEW(double,triangle_count);
  power_cell = NEW(double,ne);
  if (oom)
    return MEMORY;
  if (h>0) {
    int code = thermal_boundary(h,flight.air,owners,weights);
    if (code)
      return code;
  }
  int code = thermal_source(1,1+pair,x,y,z,radius,flight.contact);
  if (code)
    return code;
  rewind_to(mark);
  power_cell = NULL;
  for (int e=0;e<ne;e++) {
    double volume = tet_weights[e];
    for (int j=0;j<4;j++) {
      int i=tetra[4*e+j];
      const double *g = tet_derivatives+12*e+3*j;
      flight.lump[i] += .25*volume/info.meshVolume;
      flight.diag[i] += conductivity*volume*dot3(g,g);
    }
  }
  // Cell mass gets its own capacity. Pack housing follows the distributed
  // contact, while the remaining airframe mass follows reference volume.
  for (int i=0;i<nn;i++) {
    if (!(flight.lump[i]>0))
      return BAD_INPUT;
    flight.mass[i] = solid_cp*((gross-pack)*flight.lump[i]+(pack-cells)*flight.contact[i]);
    flight.diag[i] += flight.air[i]+contact_ua*flight.contact[i];
  }
  flight.mass[nn] = cells*cell_cp;
  flight.diag[nn] = contact_ua;
  for (int i=0;i<n;i++)
    flight.state[i]=initial;
  PTR(ptrNodeTemp, flight.state);
  PTR(ptrHeatSource, flight.contact);
  return cycle_info(0,initial);
}

EXPORT(cycle_status) uintptr_t cycle_status(void) {
  return (uintptr_t)flight.values;
}

// K is symmetric. Every watt crossing the contact leaves the cell group
// and enters a solid node. No direct cell-to-air flux is counted again.
static void cycle_product(const double *x, double *out) {
  thermal_product(x,out,flight.air,flight.k);
  out[nn]=0;
  for (int i=0;i<nn;i++) {
    double j=flight.ua*flight.contact[i]*(x[nn]-x[i]);
    out[i]-=j;
    out[nn]+=j;
  }
}

// Solve (K + M/tau) delta = heat + h*T_air - K*base by Jacobi PCG.
// Solving for increments avoids convergence based on an absolute temperature.
static int cycle_stage(const double *base,double tau,double watts,double ambient) {
  double *r=flight.r,*p=flight.p,*d=flight.change,*ap=flight.ap;
  cycle_product(base,r);
  double scale=0,rz=0;
  for (int i=0;i<=nn;i++) {
    r[i]=(i==nn ? watts : flight.air[i]*ambient)-r[i];
    scale+=sqr(r[i]);
    d[i]=0;
    p[i]=r[i]/(flight.diag[i]+flight.mass[i]/tau);
    rz+=p[i]*r[i];
  }
  if (scale<1e-22)
    return OK;
  for (int it=0;it<2048;it++) {
    cycle_product(p,ap);
    double denom=0;
    for (int i=0;i<=nn;i++) {
      ap[i]+=flight.mass[i]*p[i]/tau;
      denom+=ap[i]*p[i];
    }
    if (!(denom>0))
      return HEAT_STOP;
    double factor=rz/denom, norm=0, next=0;
    for (int i=0;i<=nn;i++) {
      d[i]+=factor*p[i];
      r[i]-=factor*ap[i];
      norm+=r[i]*r[i];
      next+=sqr(r[i])/(flight.diag[i]+flight.mass[i]/tau);
    }
    flight.iterations++;
    if (norm<=1e-22*scale) {
      // Verify the true equation residual, including the lumped cell.
      cycle_product(d,ap);
      cycle_product(base,r);
      norm=0;
      for (int i=0;i<=nn;i++) {
        double b=i==nn ? watts : flight.air[i]*ambient;
        norm+=sqr((b-r[i])-(ap[i]+flight.mass[i]*d[i]/tau));
      }
      if (!(norm<=1e-16*scale))
        return HEAT_STOP;
      flight.peak_residual=dmax(flight.peak_residual,sqrt(norm/scale));
      return OK;
    }
    if (!finite(next))
      return HEAT_STOP;
    for (int i=0;i<=nn;i++)
      p[i]=r[i]/(flight.diag[i]+flight.mass[i]/tau)+(next/rz)*p[i];
    rz=next;
  }
  return HEAT_STOP;
}

static void cycle_flux(const double *x, double ambient, double seconds) {
  double cooling=0,exchange=0;
  for (int i=0;i<nn;i++) {
    cooling+=flight.air[i]*(x[i]-ambient);
    exchange+=flight.contact[i]*(x[nn]-x[i]);
  }
  flight.loss+=seconds*cooling;
  flight.exchanged+=seconds*flight.ua*exchange;
}

// L-stable, stiffly accurate, second-order SDIRK. Use the same two stage
// weights for the energy audit. Each step lies in one constant-power leg.
EXPORT(cycle_step)
int cycle_step(double dt,double watts,double ambient) {
  if (!flight.state || !(dt>0 && dt<=60 && watts>=0 && watts<=1e9 &&
                           ambient>=-160 && ambient<=600))
    return BAD_INPUT;
  const double gamma=1.-.5*sqrt(2.);
  double *x=flight.state,*y=flight.stage,*d=flight.change;
  int code=cycle_stage(x,gamma*dt,watts,ambient);
  if (code)
    return code;
  for (int i=0;i<=nn;i++)
    y[i]=x[i]+d[i];
  cycle_flux(y,ambient,(1-gamma)*dt);
  for (int i=0;i<=nn;i++)
    y[i]=x[i]+(1-gamma)/gamma*d[i];
  code=cycle_stage(y,gamma*dt,watts,ambient);
  if (code)
    return code;
  for (int i=0;i<=nn;i++)
    x[i]=y[i]+d[i];
  cycle_flux(x,ambient,gamma*dt);
  flight.heat+=dt*watts;
  flight.seconds+=dt;
  return cycle_info(watts,ambient);
}
